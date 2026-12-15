package httpapi

import (
	"fmt"
	"reflect"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestAssistantActivityTimes(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200)) }
	day := days()[0]
	add := func(body string) domain.Activity {
		return decodeData[domain.Activity](t, c.call("POST", "/api/v1/days/"+day.ID+"/activities", body, 201))
	}
	tour := add(`{"name":"Tour","start_time":"09:00","duration_minutes":30}`)
	lunch := add(`{"name":"Lunch","start_time":"12:00","duration_minutes":45}`)
	flex := add(`{"name":"Shopping","duration_minutes":45}`)
	ask := func(msg string, status int) {
		t.Helper()
		body := fmt.Sprintf(`{"names":["Tour","Lunch","Shopping"],"ids":[%q,%q,%q],"message":%q}`, tour.ID, lunch.ID, flex.ID, msg)
		raw := c.call("POST", base+"/days/"+day.ID+"/assistant", body, status)
		if status == 200 && decodeData[assistantIntent](t, raw).Action != "edit" {
			t.Fatalf("expected timing preview: %s", raw)
		}
	}
	original := days()
	// The edited interval itself and flexible stops must not block a move.
	for _, msg := range []string{"Move Tour to 09:10", "Move Tour to 11:30", "Move Tour to 12:45"} {
		ask(msg, 200)
	}
	for _, msg := range []string{"Move the first stop to 11:31", "Move Tour to 12:00", "Move Tour to 12:44"} {
		ask(msg, 400)
	}
	ask("Move Tour to 13:00", 200)
	if !reflect.DeepEqual(original, days()) {
		t.Fatal("preview mutated the itinerary")
	}

	// A different stop appears while the proposal is open in another tab.
	walk := add(`{"name":"Walk","start_time":"13:15","duration_minutes":15}`)
	withWalk := days()
	ask("Move Tour to 14:00", 400) // stale IDs
	path := "/api/v1/activities/" + tour.ID
	patch := func(at string, status int) {
		t.Helper()
		c.call("PATCH", path, fmt.Sprintf(`{"start_time":%q,"revision":%d,"respect_reservations":true}`, at, tour.Revision), status)
	}
	patch("13:00", 409)
	c.call("PATCH", path, `{"duration_minutes":181,"respect_reservations":true}`, 409)
	if !reflect.DeepEqual(withWalk, days()) {
		t.Fatal("blocked edit changed saved activities")
	}
	c.call("DELETE", "/api/v1/activities/"+walk.ID, "", 204)
	patch("13:00", 200)
	saved := days()
	if got := saved[0].Activities[0]; got.StartTime == nil || *got.StartTime != "13:00" || got.ID != tour.ID {
		t.Fatalf("wrong stop or time after approval: %+v", got)
	}
	patch("14:00", 409) // stale target revision
	if !reflect.DeepEqual(saved, days()) {
		t.Fatal("stale timing proposal changed saved activities")
	}
}

func TestAssistantStaleAnchor(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: coffeePlaces{}}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200)) }
	day := days()[0]
	path := "/api/v1/days/" + day.ID
	lunch := decodeData[domain.Activity](t, c.call("POST", path+"/activities", `{"name":"Lunch","start_time":"12:00","duration_minutes":45}`, 201))
	request := fmt.Sprintf(`{"message":"Add coffee before lunch","names":["Lunch"],"ids":[%q]}`, lunch.ID)
	preview := decodeData[struct {
		Approval string `json:"approval_id"`
	}](t, c.call("POST", base+"/days/"+day.ID+"/assistant", request, 200))
	if preview.Approval == "" {
		t.Fatal("missing approval")
	}

	// Still no overlap, but the suggested 09:00 visit would now be after lunch.
	c.call("PATCH", "/api/v1/activities/"+lunch.ID, `{"start_time":"08:00"}`, 200)
	revised := days()
	c.call("POST", path+"/assistant-plan", fmt.Sprintf(`{"approval_id":%q,"idempotency_key":"before-lunch"}`, preview.Approval), 409)
	if !reflect.DeepEqual(revised, days()) {
		t.Fatal("stale anchored addition changed the day")
	}
}
