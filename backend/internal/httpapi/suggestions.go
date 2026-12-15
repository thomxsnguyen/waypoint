package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"
	"waypoint/internal/domain"
)

func (a *API) suggestions(w http.ResponseWriter, r *http.Request) error {
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	enabled := a.ModelURL != "" && a.ModelName != ""
	if r.Method == http.MethodGet {
		write(w, 200, map[string]bool{"enabled": enabled})
		return nil
	}
	unavailable := &domain.Error{Status: 503, Code: "MODEL_UNAVAILABLE", Message: "Travel suggestions are unavailable."}
	if !enabled {
		return unavailable
	}
	if !a.limits.allow("ideas:"+user(r), 1, 5) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Try again in a minute."}
	}
	// Send only the trip destination. Reservations and personal notes stay private.
	response, err := a.generateText(r.Context(), "Suggest three travel activities for this destination: "+trip.Destination, nil)
	if err != nil {
		return unavailable
	}
	write(w, 200, response)
	return nil
}

// A hosted endpoint can use an arbitrary model ID. Only the local Qwen
// family has been tested with the thinking flag and extra classifier rules.
func (a *API) localQwen35() bool {
	name := strings.ToLower(a.ModelName)
	return a.OpenAIKey == "" && (name == "qwen3.5" || strings.HasPrefix(name, "qwen3.5:"))
}

func (a *API) generateText(ctx context.Context, prompt string, format any) (string, error) {
	unavailable := &domain.Error{Status: 503, Code: "MODEL_UNAVAILABLE", Message: "The AI model is unavailable. Try again or enter the settings manually."}
	options := map[string]any{"num_predict": 256}
	input := map[string]any{"model": a.ModelName, "system": waypointInstructions, "stream": false, "prompt": prompt, "options": options}
	// Keep reasoning out of the short generation budget for hybrid Qwen models.
	if a.localQwen35() {
		input["think"] = false
	}
	if format != nil {
		input["format"] = format
		options["temperature"] = 0
		options["num_ctx"] = 4096
		options["num_thread"] = 4
	}
	path := "/api/generate"
	if a.OpenAIKey != "" {
		path = "/responses"
		input = map[string]any{"model": a.ModelName, "instructions": waypointInstructions, "input": prompt, "store": false, "max_output_tokens": 1536}
		if format != nil {
			input["text"] = map[string]any{"format": map[string]any{"type": "json_schema", "name": "waypoint_result", "strict": true, "schema": format}}
		}
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(a.ModelURL, "/")+path, bytes.NewReader(payload))
	if err != nil {
		return "", unavailable
	}
	req.Header.Set("Content-Type", "application/json")
	if a.OpenAIKey != "" {
		req.Header.Set("Authorization", "Bearer "+a.OpenAIKey)
	}
	client := http.Client{Timeout: 25 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return "", unavailable
	}
	defer res.Body.Close()
	if a.OpenAIKey != "" {
		var response struct {
			Status string
			Output []struct {
				Type    string
				Content []struct{ Type, Text string }
			}
		}
		if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 256<<10)).Decode(&response) != nil || response.Status != "completed" {
			return "", unavailable
		}
		for _, item := range response.Output {
			if item.Type == "message" {
				for _, part := range item.Content {
					if part.Type == "output_text" && strings.TrimSpace(part.Text) != "" {
						return part.Text, nil
					}
				}
			}
		}
		return "", unavailable
	}
	var result struct {
		Response   string
		Done       bool
		DoneReason string `json:"done_reason"`
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&result) != nil || !result.Done || result.DoneReason == "length" || strings.TrimSpace(result.Response) == "" {
		return "", unavailable
	}
	return result.Response, nil
}
