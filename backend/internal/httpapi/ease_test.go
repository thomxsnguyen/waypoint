package httpapi

import (
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestQuickAddPlace(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}}
	handler := api.Router()
	c := client{t, handler, "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	days := decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200))
	path := "/api/v1/days/" + days[1].ID + "/activities"
	const body = `{"provider_place_id":"museum"}`
	client{t, handler, "user-b"}.call("POST", path, body, 404)
	c.call("POST", path, `{"provider_place_id":"bad/id"}`, 400)
	c.call("POST", path, `{"provider_place_id":"museum","saved_place_id":"bad"}`, 400)
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest("POST", path, strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer user-a")
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != 201 {
				t.Errorf("quick add returned %d", rec.Code)
			}
		}()
	}
	wg.Wait()
	days = decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200))
	if len(days[0].Activities) != 0 || len(days[1].Activities) != 1 {
		t.Fatalf("unexpected activities: %+v", days)
	}
	act := days[1].Activities[0]
	if act.SavedPlaceID == "" || act.StartTime != nil || act.DurationMinutes != 60 {
		t.Fatalf("bad defaults: %+v", act)
	}
	c.call("PATCH", "/api/v1/activities/"+act.ID, `{"notes":"Keep these notes","start_time":"10:15"}`, 200)
	retry := decodeData[domain.Activity](t, c.call("POST", path, body, 201))
	if retry.ID != act.ID || retry.Notes != "Keep these notes" || retry.StartTime == nil || *retry.StartTime != "10:15" {
		t.Fatalf("retry lost edited visit: %+v", retry)
	}
	second := decodeData[domain.Activity](t, c.call("POST", "/api/v1/days/"+days[0].ID+"/activities", body, 201))
	if second.ID == act.ID || second.SavedPlaceID != act.SavedPlaceID {
		t.Fatalf("expected a new visit to the same place: %+v", second)
	}
}

func TestInitialTripBudget(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}}
	c := client{t, api.Router(), "user-a"}
	const path = "/api/v1/trips"
	input := strings.Replace(tripBody, "{", `{"request_id":"959ef885-0ff4-4d2a-a2d6-bdae43d22982","budget_cents":300099,`, 1)
	c.call("POST", path, strings.Replace(input, "300099", "-1", 1), 400)
	trip := decodeData[domain.Trip](t, c.call("POST", path, input, 201))
	organizer := path + "/" + trip.ID + "/organizer"
	o := decodeData[domain.Organizer](t, c.call("GET", organizer, "", 200))
	if o.Budget != 300099 {
		t.Fatal(o)
	}
	c.call("PUT", organizer, `{"revision":0,"budget":150000,"expenses":[],"packing":[],"destinations":[],"reservations":[]}`, 200)
	c.call("POST", path, input, 201)
	if got := decodeData[domain.Organizer](t, c.call("GET", organizer, "", 200)); got.Budget != 150000 {
		t.Fatal("retry overwrote organizer")
	}
}
