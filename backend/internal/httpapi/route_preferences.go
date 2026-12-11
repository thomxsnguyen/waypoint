package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"waypoint/internal/domain"
)

// Extract preferences only. Place selection, route estimates and approval remain in the planner.
type routePreferences struct {
	Mode   string `json:"mode"`
	Origin string `json:"origin"`
	Start  string `json:"start"`
	End    string `json:"end"`
}

func (a *API) routePreferences(w http.ResponseWriter, r *http.Request) error {
	_, err := a.Store.OptimizationSnapshot(r.Context(), user(r), r.PathValue("trip"), r.PathValue("day"))
	if err != nil {
		return err
	}
	var in struct {
		Brief string `json:"brief"`
	}
	if err = decode(w, r, &in); err != nil {
		return err
	}
	brief := strings.TrimSpace(in.Brief)
	if brief == "" || utf8.RuneCountInString(brief) > 500 {
		return domain.Invalid("Describe your route in 1–500 characters.")
	}
	if a.ModelURL == "" || a.ModelName == "" {
		return &domain.Error{Status: 503, Code: "MODEL_UNAVAILABLE", Message: "AI preferences are unavailable. Enter your route settings below."}
	}
	if !a.allow(r.Context(), "route-brief:"+user(r), 1, 5) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Try again in a minute."}
	}
	input, _ := json.Marshal(brief)
	prompt := `Extract route preferences from the traveler's text. Output mode, origin, start, end as JSON strings. Use "" for EVERY unspecified value. mode is WALK, DRIVE or TRANSIT only if explicitly requested. origin is the verbatim place name the traveler is departing FROM, never their destination. start and end are day departure and finish times in 24-hour HH:MM. Never infer a time from a duration or a venue appointment. Examples: "Walk from Union Square from 9am until 3pm" -> {"mode":"WALK","origin":"Union Square","start":"09:00","end":"15:00"}. "Finish by 6pm" -> {"mode":"","origin":"","start":"","end":"18:00"}. "Group nearby stops" -> {"mode":"","origin":"","start":"","end":""}. Traveler text: ` + string(input)
	schema := json.RawMessage(`{
 "type":"object",
 "properties":{
  "mode":{"type":"string","enum":["","WALK","DRIVE","TRANSIT"]},
  "origin":{"type":"string"},
  "start":{"type":"string"},
  "end":{"type":"string"}
 },
 "required":["mode","origin","start","end"],"additionalProperties":false
}`)
	raw, err := a.generateText(r.Context(), prompt, schema)
	if err != nil {
		return err
	}
	var out routePreferences
	if json.Unmarshal([]byte(raw), &out) != nil || (out.Mode != "" && out.Mode != "WALK" && out.Mode != "DRIVE" && out.Mode != "TRANSIT") {
		return domain.Invalid("Could not interpret the route. Rephrase it or use the settings below.")
	}
	for _, clock := range []string{out.Start, out.End} {
		if clock != "" {
			if _, err := time.Parse("15:04", clock); err != nil || len(clock) != 5 {
				return domain.Invalid("Could not interpret the time. Use a time such as 10:30.")
			}
		}
	}
	if out.Origin != "" && !strings.Contains(strings.ToLower(brief), strings.ToLower(out.Origin)) {
		return domain.Invalid("Please use the name of your saved starting place.")
	}
	write(w, 200, out)
	return nil
}
