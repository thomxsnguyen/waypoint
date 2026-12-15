package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestReservationAwarePlanning(t *testing.T) {
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Prompt string }
		if json.NewDecoder(r.Body).Decode(&in) != nil || strings.Contains(in.Prompt, "PRIVATE") {
			t.Error("invalid prompt or organizer data exposed to model")
		}
		response := `{"Date":"","Start":"09:00","End":"17:00","Search":"museums"}`
		if strings.HasPrefix(in.Prompt, "Classify") {
			response = `{"action":"full_day","search":"museum"}`
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"response": response, "done": true})
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: testPlaces{}, ModelURL: model.URL, ModelName: "test"}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	getDays := func() []domain.Day {
		return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200))
	}
	days := getDays()
	organizer := base + "/organizer"
	save := func(o domain.Organizer) domain.Organizer {
		raw, _ := json.Marshal(o)
		return decodeData[domain.Organizer](t, c.call("PUT", organizer, string(raw), 200))
	}
	o := decodeData[domain.Organizer](t, c.call("GET", organizer, "", 200))
	o.Reservations = []domain.Reservation{
		{Name: "PRIVATE inbound flight", Kind: "Flight", Date: days[0].Date, Reference: "PRIVATE reference", Details: &domain.BookingDetails{DepartureTime: "07:15", ArrivalTime: "10:15"}},
		{Name: "PRIVATE hotel", Kind: "Hotel", Date: days[0].Date, Details: &domain.BookingDetails{Address: "PRIVATE address", ArrivalTime: "11:00 a.m.", Checkout: days[1].Date, DepartureTime: "9:30 AM"}},
		{Name: "PRIVATE breakfast", Kind: "Restaurant", Date: days[1].Date, Details: &domain.BookingDetails{ArrivalTime: "10:00", DepartureTime: "11:15"}},
		{Name: "PRIVATE return flight", Kind: "Flight", Date: days[2].Date, Details: &domain.BookingDetails{DepartureTime: "09:00"}},
	}
	o = save(o)
	first := base + "/days/" + days[0].ID
	c.call("POST", first+"/generate-plan", "{}", 204)
	firstDay := getDays()[0]
	if len(firstDay.Activities) != 1 || firstDay.Activities[0].StartTime == nil || *firstDay.Activities[0].StartTime != "11:15" {
		t.Fatalf("expected first visit after flight and hotel check-in, got %+v", firstDay)
	}
	stop := firstDay.Activities[0]
	// Neither an explicit edit nor a model-classified full-day replacement
	// should offer a preview that overlaps the inbound flight.
	for _, message := range []string{"Move the first stop to 9am", "Spend the whole day at the museum"} {
		c.call("POST", first+"/assistant", fmt.Sprintf(`{"names":["Museum"],"ids":[%q],"message":%q}`, stop.ID, message), 400)
	}
	c.call("PATCH", "/api/v1/activities/"+stop.ID, `{"start_time":"09:00","respect_reservations":true}`, 409)
	skipped := decodeData[map[string]string](t, c.call("POST", base+"/days/"+days[2].ID+"/generate-plan", "{}", 200))
	if skipped["skipped"] != "reservations" {
		t.Fatalf("fully booked day was not recognized: %v", skipped)
	}

	// Create a preview for an empty day, then make it stale in the Organizer.
	second := base + "/days/" + days[1].ID
	var plan struct {
		Approval string               `json:"approval_id"`
		Visits   []store.PlannedVisit `json:"visits"`
	}
	preview := c.call("POST", second+"/assistant", `{"message":"Plan this day around my reservations"}`, 200)
	if err := json.Unmarshal(preview, &plan); err != nil || plan.Approval == "" || len(plan.Visits) != 1 || plan.Visits[0].Start != "11:30" {
		t.Fatalf("unexpected day preview %s", preview)
	}
	o.Reservations = append(o.Reservations, domain.Reservation{Name: "PRIVATE last minute tour", Kind: "Activity", Date: days[1].Date, Details: &domain.BookingDetails{ArrivalTime: "12:00"}})
	o = save(o)
	apply := "/api/v1/days/" + days[1].ID + "/assistant-plan"
	body := fmt.Sprintf(`{"approval_id":%q,"idempotency_key":"day-two"}`, plan.Approval)
	c.call("POST", apply, body, 409)
	if after := getDays(); !reflect.DeepEqual(after[0], firstDay) || len(after[1].Activities)+len(after[2].Activities) != 0 {
		t.Fatal("a blocked change modified the schedule")
	}

	// The failed save must roll back approval consumption. A committed retry
	// remains idempotent even after another appointment is added.
	tour := o.Reservations[3]
	o.Reservations = o.Reservations[:3]
	o = save(o)
	c.call("POST", apply, body, 204)
	o.Reservations = append(o.Reservations, tour)
	o = save(o)
	c.call("POST", apply, body, 204)
	if visits := getDays()[1].Activities; len(visits) != 1 || visits[0].StartTime == nil || *visits[0].StartTime != "11:30" {
		t.Fatalf("replay changed the saved schedule: %+v", visits)
	}
	if current := decodeData[domain.Organizer](t, c.call("GET", organizer, "", 200)); !reflect.DeepEqual(current, o) {
		t.Fatal("planning altered reservations")
	}
}

func TestOvernightUndoChecksBothDates(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	days := decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200))
	visit := decodeData[domain.Activity](t, c.call("POST", "/api/v1/days/"+days[0].ID+"/activities", `{"start_time":"23:30","duration_minutes":60}`, 201))
	path := "/api/v1/activities/" + visit.ID
	const edit = `{"start_time":"21:30","respect_reservations":true}`
	const undo = `{"start_time":"23:30","respect_reservations":true}`
	c.call("PATCH", path, edit, 200)
	c.call("PATCH", path, undo, 200)
	c.call("PATCH", path, edit, 200)
	o := decodeData[domain.Organizer](t, c.call("GET", base+"/organizer", "", 200))
	o.Reservations = []domain.Reservation{{Name: "Midnight transfer", Kind: "Activity", Date: days[1].Date, Details: &domain.BookingDetails{ArrivalTime: "00:15"}}}
	data, _ := json.Marshal(o)
	c.call("PUT", base+"/organizer", string(data), 200)
	c.call("PATCH", path, undo, 409)
}

func TestFlightConstraintsArePrivateAndRecomputed(t *testing.T) {
	_, owner, editor, id := sharedItinerary(t)
	base := "/api/v1/trips/" + id
	day := decodeData[[]domain.Day](t, owner.call("GET", base+"/days", "", 200))[1]
	schedule := "/api/v1/days/" + day.ID + "/reservation-schedule"
	editor.call("GET", schedule, "", 404)
	o := decodeData[domain.Organizer](t, owner.call("GET", base+"/organizer", "", 200))
	o.Reservations = []domain.Reservation{{Kind: "Flight", Name: "PRIVATE ticket", Date: day.Date, Details: &domain.BookingDetails{Segments: []domain.FlightSegment{{
		Origin: "LAX", Destination: "JFK", DepartureDate: day.Date, DepartureTime: "07:00", ArrivalDate: day.Date, ArrivalTime: "15:00", Passengers: []string{"PRIVATE traveler"},
	}}}}}
	check := func(want [][2]int) {
		t.Helper()
		raw, _ := json.Marshal(o)
		o = decodeData[domain.Organizer](t, owner.call("PUT", base+"/organizer", string(raw), 200))
		response := owner.call("GET", schedule, "", 200)
		if strings.Contains(string(response), "PRIVATE") {
			t.Fatal("private fields leaked in constraints")
		}
		blocks := decodeData[struct {
			Busy, Flights [][2]int
			Incomplete    bool
		}](t, response)
		if blocks.Incomplete || !reflect.DeepEqual(blocks.Busy, want) || !reflect.DeepEqual(blocks.Flights, want) {
			t.Fatalf("%+v expected %v", blocks, want)
		}
	}
	check([][2]int{{240, 780}})
	o.Reservations[0].Details.Segments[0].ArrivalTime = "17:00"
	check([][2]int{{240, 900}})
	o.Reservations[0].Status = "cancelled"
	check([][2]int{})
}
