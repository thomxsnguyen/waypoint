package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestTripOrganizer(t *testing.T) {
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload struct{ Model, Prompt string }
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil || r.URL.Path != "/api/generate" || payload.Model != "demo" || !strings.Contains(payload.Prompt, "Tokyo") || strings.Contains(payload.Prompt, "PRIVATE") {
			t.Error("unexpected model request")
		}
		w.Write([]byte(`{"done":true,"response":"Visit the garden."}`))
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, ModelURL: model.URL, ModelName: "demo"}
	h := api.Router()
	a := client{t, h, "user-a"}
	b := client{t, h, "user-b"}
	trip := decodeData[domain.Trip](t, a.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	path := base + "/organizer"
	original := decodeData[domain.Organizer](t, a.call("GET", path, "", 200))
	if original.Revision != 0 || original.Packing == nil {
		t.Fatal("invalid defaults")
	}
	original.Budget = 5000
	original.Reservations = append(original.Reservations, domain.Reservation{
		Name: "Hotel", Date: "2026-11-01", Kind: "Hotel", Reference: "PRIVATE",
		Details: &domain.BookingDetails{Provider: "Chase Travel"},
	})
	body, _ := json.Marshal(original)
	b.call("GET", path, "", 404)
	b.call("PUT", path, string(body), 404)
	result := decodeData[domain.Organizer](t, a.call("PUT", path, string(body), 200))
	if result.Revision != 1 {
		t.Fatal("version not advanced")
	}
	a.call("PUT", path, string(body), 409)
	saved := decodeData[domain.Organizer](t, a.call("GET", path, "", 200))
	if saved.Budget != 5000 || saved.Revision != 1 || len(saved.Reservations) != 1 {
		t.Fatal("lost organizer data")
	}
	if saved.Reservations[0].ID == "" || saved.Reservations[0].ID != result.Reservations[0].ID {
		t.Fatal("booking link changed after reload")
	}
	if d := saved.Reservations[0].Details; d == nil || d.Provider != "Chase Travel" {
		t.Fatal("lost booking provider after reload")
	}
	duplicate := saved
	duplicate.Reservations = append(duplicate.Reservations, saved.Reservations[0])
	body, _ = json.Marshal(duplicate)
	a.call("PUT", path, string(body), 400)
	saved.Budget = -1
	body, _ = json.Marshal(saved)
	a.call("PUT", path, string(body), 400)
	b.call("POST", base+"/suggestions", "", 404)
	if decodeData[string](t, a.call("POST", base+"/suggestions", "", 200)) != "Visit the garden." {
		t.Fatal("missing model output")
	}
	api.ModelName = ""
	a.call("POST", base+"/suggestions", "", 503)
}
