package httpapi

import (
	"context"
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

type coffeePlaces struct {
	testPlaces
}

func (coffeePlaces) Search(_ context.Context, query, destination string) ([]domain.Place, error) {
	if query != "coffee shop" || destination != "Tokyo, Japan" {
		return nil, fmt.Errorf("unrelated search: %q in %q", query, destination)
	}
	return []domain.Place{
		{ProviderPlaceID: "museum", PrimaryType: "museum", Name: "Museum"},
		{ProviderPlaceID: "cafe", PrimaryType: "cafe", Name: "Cafe"},
	}, nil
}

func TestAnchoredVisit(t *testing.T) {
	// Reproduce a model treating a 'before' request as 'after', with Places
	// returning a museum ahead of the requested cafe.
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input struct{ Prompt string }
		_ = json.NewDecoder(r.Body).Decode(&input)
		reply := `{"action":"add","stop":1,"search":"coffee shop"}`
		if strings.HasPrefix(input.Prompt, "Extract") {
			reply = `{"Date":"","Start":"14:00","End":"17:00","Search":"coffee shop"}`
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"response": reply, "done": true})
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: coffeePlaces{}, ModelURL: model.URL, ModelName: "fixture"}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	root := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", root+"/days", "", 200)) }
	day := days()[0]
	path := "/api/v1/days/" + day.ID
	lunch := decodeData[domain.Activity](t, c.call("POST", path+"/activities", `{"name":"Lunch","start_time":"12:00","duration_minutes":45}`, 201))
	endpoint := root + "/days/" + day.ID + "/assistant"
	request := func(message string) string {
		return fmt.Sprintf(`{"message":%q,"names":["Lunch"],"ids":[%q]}`, message, lunch.ID)
	}
	before := days()
	var plan struct {
		Approval string `json:"approval_id"`
		Visits   []store.PlannedVisit
		Addition bool
		Remove   []domain.Activity
	}
	body := request("Add a coffee shop before lunch.")
	other := client{t, c.handler, "user-b"}
	other.call("POST", endpoint, body, 404)
	raw := c.call("POST", endpoint, body, 200)
	if json.Unmarshal(raw, &plan) != nil || plan.Approval == "" || !plan.Addition || len(plan.Remove) != 0 || len(plan.Visits) != 1 {
		t.Fatalf("invalid proposal: %s", raw)
	}
	if visit := plan.Visits[0]; visit.ProviderID != "cafe" || visit.Start < "09:00" || visit.Start > "11:15" || visit.Minutes != 30 {
		t.Fatalf("unexpected coffee preview: %s", raw)
	}
	after := decodeData[struct{ Visits []store.PlannedVisit }](t, c.call("POST", endpoint, request("Add a coffee break after lunch"), 200))
	if len(after.Visits) != 1 || after.Visits[0].Start != "13:00" {
		t.Fatalf("missing post-lunch travel margin: %+v", after)
	}

	// Neither an unrelated result nor a nonexistent anchor should create an approval.
	api.Places = testPlaces{}
	for _, message := range []string{"Include a café after lunch", "Add coffee before breakfast"} {
		result := decodeData[assistantIntent](t, c.call("POST", endpoint, request(message), 200))
		if result.Action != "reply" || result.Reply == "" {
			t.Errorf("expected a clarification, got %+v", result)
		}
	}
	if !reflect.DeepEqual(before, days()) {
		t.Fatal("preview changed saved itinerary")
	}
	apply := fmt.Sprintf(`{"approval_id":%q,"idempotency_key":"coffee"}`, plan.Approval)
	c.call("POST", path+"/assistant-plan", apply, 204)
	c.call("POST", path+"/assistant-plan", apply, 204)
	saved := days()
	if len(saved[0].Activities) != 2 || !reflect.DeepEqual(saved[1:], before[1:]) {
		t.Fatalf("unexpected number of changes: %+v", saved)
	}
	if kept := saved[0].Activities[1]; kept.ID != lunch.ID || kept.StartTime == nil || *kept.StartTime != "12:00" {
		t.Fatalf("unexpected itinerary: %+v", saved)
	}
}

func TestBookingContextIsPrivate(t *testing.T) {
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Prompt string }
		if json.NewDecoder(r.Body).Decode(&in) != nil || !strings.HasPrefix(in.Prompt, "Extract a single day plan") || strings.Contains(in.Prompt, "QA-PRIVATE") {
			t.Errorf("expected day extraction without private booking data")
		}
		// A date inferred by the model cannot silently switch the selected day.
		_ = json.NewEncoder(w).Encode(map[string]any{"response": `{"Date":"2026-11-02","Start":"09:00","End":"17:00","Search":"museums"}`, "done": true})
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: testPlaces{}, ModelURL: model.URL, ModelName: "fixture"}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	root := "/api/v1/trips/" + trip.ID
	day := decodeData[[]domain.Day](t, c.call("GET", root+"/days", "", 200))[0]
	endpoint := root + "/days/" + day.ID + "/assistant"
	organize := root + "/organizer"
	bookings := decodeData[domain.Organizer](t, c.call("GET", organize, "", 200))
	bookings.Reservations = []domain.Reservation{{Name: "QA-PRIVATE", Kind: "Flight", Date: day.Date, Reference: "QA-PRIVATE"}}
	save := func() {
		data, _ := json.Marshal(bookings)
		bookings = decodeData[domain.Organizer](t, c.call("PUT", organize, string(data), 200))
	}
	save()
	const request = `{"message":"Plan everything around my bookings."}`
	reply := decodeData[assistantIntent](t, c.call("POST", endpoint, request, 200))
	if reply.Action != "reply" || !strings.Contains(reply.Reply, "incomplete") {
		t.Fatalf("unexpected reply %+v", reply)
	}
	bookings.Reservations[0].Details = &domain.BookingDetails{DepartureTime: "07:15", ArrivalTime: "10:15"}
	save()
	preview := decodeData[struct {
		DayID  string `json:"day_id"`
		Visits []store.PlannedVisit
	}](t, c.call("POST", endpoint, request, 200))
	if preview.DayID != day.ID || len(preview.Visits) != 1 || preview.Visits[0].Start != "11:15" {
		t.Fatalf("invalid preview %+v", preview)
	}
}

func TestUnrelatedProposals(t *testing.T) {
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Prompt string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		response := `{"action":"swap","stop":1,"search":"museum"}`
		if strings.Contains(in.Prompt, "walkable") {
			response = `{"action":"edit","stop":1,"start":"08:00"}`
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"response": response, "done": true})
	}))
	defer model.Close()
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: testPlaces{}, ModelURL: model.URL, ModelName: "fixture"}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	root := "/api/v1/trips/" + trip.ID
	day := decodeData[[]domain.Day](t, c.call("GET", root+"/days", "", 200))[0]
	stop := decodeData[domain.Activity](t, c.call("POST", "/api/v1/days/"+day.ID+"/activities", `{"name":"Garden","start_time":"09:00","duration_minutes":45}`, 201))
	for _, message := range []string{
		"Make everything walkable.", "Only change the afternoon.", "Change my hotel.",
		"Change my flight to a later one.", "Swap day 2 and day 3.", "Replace it with something cheaper.",
		"My flight got delayed by 4 hours.", "Can you change only the morning?", "Make everything walkable for 4 of us.",
	} {
		raw := fmt.Sprintf(`{"message":%q,"names":["Garden"],"ids":[%q]}`, message, stop.ID)
		result := decodeData[assistantIntent](t, c.call("POST", root+"/days/"+day.ID+"/assistant", raw, 200))
		if result.Action != "reply" || result.Reply == "" {
			t.Errorf("%s resulted in a bogus proposal: %+v", message, result)
		}
	}
}

func TestExplicitAdditionWindows(t *testing.T) {
	lunch := "12:00"
	day := domain.Day{Date: "2027-02-01", Activities: []domain.Activity{{Name: "Lunch", StartTime: &lunch, DurationMinutes: 60}, {Name: "Tour"}}}
	for _, c := range []struct{ message, search, start, end string }{
		{"Could you fit in a café before lunch?", "coffee shop", "09:00", "12:00"},
		{"Please schedule a museum after lunch.", "museum", "13:00", "23:59"},
		{"Add more local restaurants.", "restaurant", "09:00", "17:00"},
	} {
		spec, clarify, ok := requestedVisit(c.message, []string{"Lunch", "Tour"}, day)
		if !ok || clarify != "" || spec.Start != c.start || spec.End != c.end || spec.Search != c.search {
			t.Errorf("%s got %+v, %s", c.message, spec, clarify)
		}
	}
	for _, names := range [][]string{{"Lunch", "Lunch"}, {"Breakfast", "Lunch"}, {"Breakfast", "Tour"}} {
		_, clarify, ok := requestedVisit("Add a cafe before lunch", names, day)
		if !ok || clarify == "" {
			t.Errorf("no clarification for %v", names)
		}
	}
}
