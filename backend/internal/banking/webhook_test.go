package banking

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	jose "github.com/go-jose/go-jose/v4"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestWebhookBindsBodyAndTime(t *testing.T) {
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	key := jose.JSONWebKey{Key: &priv.PublicKey, KeyID: "sandbox-key", Algorithm: "ES256"}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { json.NewEncoder(w).Encode(map[string]any{"key": key}) }))
	defer server.Close()
	s := Service{http: server.Client(), baseURL: server.URL}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.ES256, Key: priv}, (&jose.SignerOptions{}).WithHeader("kid", key.KeyID))
	if err != nil {
		t.Fatal(err)
	}
	body := []byte(`{"item_id":"test"}`)
	sign := func(at time.Time) string {
		claims, _ := json.Marshal(map[string]any{"iat": at.Unix(), "request_body_sha256": fmt.Sprintf("%x", sha256.Sum256(body))})
		sig, err := signer.Sign(claims)
		if err != nil {
			t.Fatal(err)
		}
		val, err := sig.CompactSerialize()
		if err != nil {
			t.Fatal(err)
		}
		return val
	}
	now := sign(time.Now())
	ctx := context.Background()
	if !s.Verify(ctx, now, body) || s.Verify(ctx, now, []byte("modified")) || s.Verify(ctx, sign(time.Now().Add(-6*time.Minute)), body) || s.Verify(ctx, "", body) {
		t.Fatal("incorrect notification verification")
	}
}
