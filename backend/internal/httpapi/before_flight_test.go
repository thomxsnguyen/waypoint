package httpapi

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestBeforeFlight(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: testPlaces{}}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", strings.Replace(tripBody, "America/Los_Angeles", "Asia/Tokyo", 1), 201))
	base := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200)) }
	day := days()[2]
	path := "/api/v1/days/" + day.ID
	stop := decodeData[domain.Activity](t, c.call("POST", path+"/activities", `{"name":"Park","start_time":"12:00","duration_minutes":45}`, 201))
	original := days()
	ask := func(message string) json.RawMessage {
		t.Helper()
		request := fmt.Sprintf(`{"message":%q,"names":["Park"],"ids":[%q]}`, message, stop.ID)
		raw := c.call("POST", base+"/days/"+day.ID+"/assistant", request, 200)
		if strings.Contains(string(raw), "PRIVATE") {
			t.Fatal("private flight details in reply")
		}
		return raw
	}
	org := base + "/organizer"
	read := func() domain.Organizer { return decodeData[domain.Organizer](t, c.call("GET", org, "", 200)) }
	bookings := read()
	save := func() {
		data, _ := json.Marshal(bookings)
		bookings = decodeData[domain.Organizer](t, c.call("PUT", org, string(data), 200))
	}
	bookings.Reservations = []domain.Reservation{
		{Kind: "Hotel", Name: "Stay", Date: trip.StartDate, Details: &domain.BookingDetails{Checkout: day.Date, DepartureTime: "10:00"}},
		{Kind: "Flight", Name: "PRIVATE return", Date: day.Date, Reference: "PRIVATE", Details: &domain.BookingDetails{ArrivalTime: "21:00"}},
	}
	save()
	if got := decodeData[assistantIntent](t, ask("What can we do before our return flight?")); got.Action != "reply" || !strings.Contains(got.Reply, "departure time") {
		t.Fatalf("missing departure was guessed: %+v", got)
	}
	// Tokyo and LA have different local dates/times. The cutoff must be
	// derived from the departure, not the arrival or the server clock.
	bookings.Reservations[1].Details = &domain.BookingDetails{Segments: []domain.FlightSegment{{
		Origin: "HND", Destination: "LAX", DepartureDate: day.Date, DepartureTime: "19:30", ArrivalDate: day.Date, ArrivalTime: "13:10",
	}}}
	save()
	plan := decodeData[struct {
		Approval   string `json:"approval_id"`
		Day        string `json:"day_id"`
		Start, End string
		Visits     []store.PlannedVisit
		Remove     []domain.Activity
	}](t, ask("Give me more things to do before my flight."))
	if plan.Approval == "" || plan.Day != day.ID || plan.Start != "10:15" || plan.End != "16:30" || len(plan.Remove) != 0 || len(plan.Visits) != 1 || plan.Visits[0].Start != "10:15" || plan.Visits[0].Minutes != 60 {
		t.Fatalf("unexpected preflight preview: %+v", plan)
	}
	if !reflect.DeepEqual(original, days()) || !reflect.DeepEqual(bookings, read()) {
		t.Fatal("preview changed saved data")
	}
	// A cancelled flight removes the time mask entirely. A stale proposal
	// must still be rejected even though there is no longer an overlap.
	bookings.Reservations[1].Status = "cancelled"
	save()
	apply := fmt.Sprintf(`{"approval_id":%q,"idempotency_key":"preflight"}`, plan.Approval)
	c.call("POST", path+"/assistant-plan", apply, 409)
	if !reflect.DeepEqual(original, days()) || !reflect.DeepEqual(bookings, read()) {
		t.Fatal("stale approval changed saved data")
	}
	bookings.Reservations[1].Status = ""
	save()
	c.call("POST", path+"/assistant-plan", apply, 204)
	c.call("POST", path+"/assistant-plan", apply, 204)
	saved := days()
	if len(saved[2].Activities) != 2 || saved[2].Activities[1].ID != stop.ID || !reflect.DeepEqual(saved[:2], original[:2]) || !reflect.DeepEqual(bookings, read()) {
		t.Fatal("approval failed to preserve existing activities or bookings")
	}
}
