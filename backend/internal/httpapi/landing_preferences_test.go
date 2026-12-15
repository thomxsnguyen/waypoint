package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

const planningChoices = "We don't like museums. We prefer public transportation. We want to sleep in every morning. One of us is vegetarian. Make day 3 cheaper."

func TestLandingDayPreferences(t *testing.T) {
	start, theme := landingDayPreferences("We love museums.", "local culture and museums", 5)
	if start != "9am" || theme != "local culture and museums" {
		t.Fatalf("overrode defaults without explicit preferences: %s %s", start, theme)
	}
	start, theme = landingDayPreferences(planningChoices, "local culture and museums", 5)
	if start != "10am" || strings.Contains(theme, "museum") || strings.Contains(theme, "low-cost") {
		t.Fatalf("ignored exclusions or used another day's budget: %s %s", start, theme)
	}
	_, theme = landingDayPreferences(planningChoices, "neighborhood markets and food", 2)
	if !strings.Contains(theme, "vegetarian options") || !strings.Contains(theme, "public transit") {
		t.Fatalf("missing food or transport preference: %s", theme)
	}
	_, theme = landingDayPreferences(planningChoices, "parks", 3)
	if !strings.Contains(theme, "low-cost") {
		t.Fatalf("missed the requested low-cost day: %s", theme)
	}
}

type mixedVenues struct{ testPlaces }

func (mixedVenues) Search(context.Context, string, string) ([]domain.Place, error) {
	return []domain.Place{
		{ProviderPlaceID: "museum-by-type", Name: "Exhibit", PrimaryType: "museum"},
		{ProviderPlaceID: "museum-by-name", Name: "History Museum"},
		{ProviderPlaceID: "park", Name: "Park", PrimaryType: "park"},
	}, nil
}

func TestLandingPreferencesApplied(t *testing.T) {
	// The model ignored the later start and Places returned museums first.
	// Check the itinerary and saved places, not just the prompt.
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input struct{ Prompt string }
		if json.NewDecoder(r.Body).Decode(&input) != nil || !strings.Contains(input.Prompt, "from 10am to 5pm") ||
			!strings.Contains(input.Prompt, "vegetarian options") {
			t.Error("day request missed group preferences")
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"response": `{"Date":"","Start":"08:00","End":"17:00","Search":"local sights"}`, "done": true})
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: mixedVenues{}, ModelURL: model.URL, ModelName: "fixture"}
	c := client{t, api.Router(), "user-a"}
	body := strings.Replace(tripBody, "Autumn", planningChoices, 1)
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", body, 201))
	base := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200)) }
	c.call("POST", base+"/days/"+days()[1].ID+"/generate-plan", "{}", 204)
	visits := days()[1].Activities
	places := decodeData[[]domain.SavedPlace](t, c.call("GET", base+"/places", "", 200))
	if len(visits) != 1 || visits[0].StartTime == nil || *visits[0].StartTime != "10:00" ||
		len(places) != 1 || places[0].ProviderPlaceID != "park" || visits[0].SavedPlaceID != places[0].ID {
		t.Fatalf("saved itinerary violated group preferences: %+v %+v", visits, places)
	}
}
