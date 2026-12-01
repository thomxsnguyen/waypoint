package httpapi

import (
	"bytes"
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
	payload, err := json.Marshal(map[string]any{"model": a.ModelName, "stream": false, "prompt": "Suggest three travel activities for this destination: " + trip.Destination, "options": map[string]int{"num_predict": 256}})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(r.Context(), "POST", strings.TrimRight(a.ModelURL, "/")+"/api/generate", bytes.NewReader(payload))
	if err != nil {
		return unavailable
	}
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 25 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return unavailable
	}
	defer res.Body.Close()
	var result struct {
		Response string
		Done     bool
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&result) != nil || !result.Done || strings.TrimSpace(result.Response) == "" {
		return unavailable
	}
	write(w, 200, result.Response)
	return nil
}
