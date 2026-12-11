package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHostedPlannerResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/responses" || r.Header.Get("Authorization") != "Bearer test-key" {
			t.Error("incorrect hosted request")
		}
		var in struct {
			Instructions string
			Store        *bool
			Text         struct {
				Format struct {
					Strict bool
					Type   string
				}
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Instructions != waypointInstructions || in.Store == nil || *in.Store || !in.Text.Format.Strict || in.Text.Format.Type != "json_schema" {
			t.Error("incorrect structured output configuration")
		}
		w.Write([]byte(`{"status":"completed","output":[{"type":"reasoning"},{"type":"message","content":[{"type":"output_text","text":"{}"}]}]}`))
	}))
	defer server.Close()
	a := API{ModelURL: server.URL, ModelName: "gpt-5-mini", OpenAIKey: "test-key"}
	text, err := a.generateText(t.Context(), "Plan a trip", json.RawMessage(`{"type":"object","properties":{},"additionalProperties":false}`))
	if err != nil || text != "{}" {
		t.Fatalf("unexpected response %q: %v", text, err)
	}
}
