// Package banking integrates Waypoint with synthetic Plaid Sandbox accounts.
package banking

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Service struct {
	Pool                      *pgxpool.Pool
	clientID, secret, baseURL string
	http                      *http.Client
	vault                     cipher.AEAD
}

func New(pool *pgxpool.Pool, id, secret, key string) (*Service, error) {
	if id == "" && secret == "" && key == "" {
		return nil, nil
	}
	raw, err := base64.StdEncoding.DecodeString(key)
	if err != nil || len(raw) != 32 || id == "" || secret == "" {
		return nil, errors.New("bank sync requires Plaid Sandbox credentials and a base64-encoded 32-byte encryption key")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, err
	}
	vault, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Service{pool, id, secret, "https://sandbox.plaid.com", &http.Client{Timeout: 12 * time.Second}, vault}, nil
}

func (s *Service) call(ctx context.Context, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", s.baseURL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("PLAID-CLIENT-ID", s.clientID)
	req.Header.Set("PLAID-SECRET", s.secret)
	res, err := s.http.Do(req)
	if err != nil {
		return errors.New("Sandbox connection unavailable")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return errors.New("Sandbox declined " + path)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(out)
}

func (s *Service) Link(ctx context.Context, owner string) (string, error) {
	var out struct {
		Token string `json:"link_token"`
	}
	err := s.call(ctx, "/link/token/create", map[string]any{"client_name": "Waypoint Sandbox", "language": "en", "country_codes": []string{"US"}, "products": []string{"transactions"}, "user": map[string]string{"client_user_id": owner}, "account_filters": map[string]any{"credit": map[string]any{"account_subtypes": []string{"credit card"}}}}, &out)
	return out.Token, err
}

func (s *Service) remove(ctx context.Context, token string) error {
	return s.call(ctx, "/item/remove", map[string]string{"access_token": token}, &struct{}{})
}

func (s *Service) Connect(ctx context.Context, owner, public, account string) error {
	var out struct {
		Token string `json:"access_token"`
		Item  string `json:"item_id"`
	}
	if err := s.call(ctx, "/item/public_token/exchange", map[string]string{"public_token": public}, &out); err != nil {
		return err
	}
	var accounts struct {
		Accounts []struct {
			ID      string `json:"account_id"`
			Subtype string
		}
	}
	err := s.call(ctx, "/accounts/get", map[string]string{"access_token": out.Token}, &accounts)
	valid := false
	for _, a := range accounts.Accounts {
		if a.ID == account && a.Subtype == "credit card" {
			valid = true
		}
	}
	if err == nil && !valid {
		err = errors.New("select a Sandbox credit card")
	}
	if err == nil {
		sealed := s.vault.Seal(nil, nil, []byte(out.Token), []byte(owner))
		_, err = s.Pool.Exec(ctx, "INSERT INTO bank_items(user_id,item_id,account_id,token) VALUES($1,$2,$3,$4)", owner, out.Item, account, sealed)
	}
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()
		_ = s.remove(cleanup, out.Token)
	}
	return err
}
