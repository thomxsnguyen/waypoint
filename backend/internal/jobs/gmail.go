package jobs

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/clerk/clerk-sdk-go/v2/user"
	"io"
	"net/http"
	"strings"
	"waypoint/internal/domain"
)

func GmailSubject(ctx context.Context, subject, id string) (string, error) {
	tokens, err := user.ListOAuthAccessTokens(ctx, &user.ListOAuthAccessTokensParams{ID: subject, Provider: "google"})
	if err != nil {
		return "", err
	}
	if len(tokens.OAuthAccessTokens) != 1 {
		return "", domain.Invalid("Connect one Google account with Gmail metadata access in your account settings.")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", "https://gmail.googleapis.com/gmail/v1/users/me/messages/"+id+"?format=metadata&metadataHeaders=Subject", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+tokens.OAuthAccessTokens[0].Token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 || resp.StatusCode == 403 || resp.StatusCode == 404 {
		return "", domain.Invalid("Check the message ID and your connected Google account’s Gmail permissions.")
	}
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("gmail status %d", resp.StatusCode)
	}
	var msg struct {
		Payload struct {
			Headers []struct{ Name, Value string }
		}
	}
	if err = json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&msg); err != nil {
		return "", err
	}
	for _, h := range msg.Payload.Headers {
		if strings.EqualFold(h.Name, "subject") && strings.TrimSpace(h.Value) != "" {
			return h.Value, nil
		}
	}
	return "", domain.Invalid("The message needs a subject to name the reservation.")
}
