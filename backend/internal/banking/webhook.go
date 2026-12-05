package banking

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	jose "github.com/go-jose/go-jose/v4"
	"time"
)

// Verify the signature, issuance time and hash of the exact request bytes before scheduling work.
func (s *Service) Verify(ctx context.Context, signature string, body []byte) bool {
	signed, err := jose.ParseSignedCompact(signature, []jose.SignatureAlgorithm{jose.ES256})
	if err != nil || len(signed.Signatures) != 1 {
		return false
	}
	kid := signed.Signatures[0].Protected.KeyID
	if kid == "" || len(kid) > 200 {
		return false
	}
	var result struct{ Key json.RawMessage }
	if err = s.call(ctx, "/webhook_verification_key/get", map[string]string{"key_id": kid}, &result); err != nil {
		return false
	}
	var key jose.JSONWebKey
	var meta struct {
		Expired *int64 `json:"expired_at"`
	}
	if json.Unmarshal(result.Key, &key) != nil || json.Unmarshal(result.Key, &meta) != nil || key.KeyID != kid || meta.Expired != nil {
		return false
	}
	payload, err := signed.Verify(key.Key)
	if err != nil {
		return false
	}
	var claims struct {
		Issued int64  `json:"iat"`
		Hash   string `json:"request_body_sha256"`
	}
	if json.Unmarshal(payload, &claims) != nil {
		return false
	}
	age := time.Since(time.Unix(claims.Issued, 0))
	if age < -30*time.Second || age > 5*time.Minute {
		return false
	}
	digest := sha256.Sum256(body)
	return subtle.ConstantTimeCompare([]byte(hex.EncodeToString(digest[:])), []byte(claims.Hash)) == 1
}
func (s *Service) Notify(ctx context.Context, body []byte) error {
	var event struct {
		Item string `json:"item_id"`
		Type string `json:"webhook_type"`
		Code string `json:"webhook_code"`
	}
	if json.Unmarshal(body, &event) != nil {
		return errors.New("invalid Sandbox event")
	}
	if event.Type != "TRANSACTIONS" || event.Code != "SYNC_UPDATES_AVAILABLE" {
		return nil
	}
	_, err := s.Pool.Exec(ctx, "UPDATE bank_items SET next_sync=now() WHERE item_id=$1", event.Item)
	return err
}
