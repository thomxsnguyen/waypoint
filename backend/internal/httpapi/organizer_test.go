package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestPrivateFlightImport(t *testing.T) {
	_, owner, editor, id := sharedItinerary(t)
	base := "/api/v1/trips/" + id
	path := base + "/organizer"
	const body = `{
		"revision":0, "expenses":[], "packing":[], "destinations":[],
		"reservations":[{
			"kind":"Flight", "name":"Tokyo flights", "date":"2026-10-30", "reference":"TESTPNR",
			"source_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
			"details":{"segments":[
				{"origin":"LAX", "destination":"NRT", "airline":"Example Air", "flight_number":"EX 123",
				 "departure_date":"2026-10-30", "departure_time":"10:30", "arrival_date":"2026-10-31",
				 "arrival_time":"15:45", "cabin":"Economy", "seat":"24A"},
				{"origin":"NRT", "destination":"LAX", "departure_date":"2026-11-02"}
			]}
		}]
	}`
	owner.call("PUT", path, strings.Replace(body, "LAX", "LA", 1), 400)
	owner.call("PUT", path, body, 200)
	editor.call("GET", path, "", 404)
	if strings.Contains(string(editor.call("GET", base, "", 200)), "TESTPNR") {
		t.Fatal("shared trip exposed flight reference")
	}
	var want domain.Organizer
	if err := json.Unmarshal([]byte(body), &want); err != nil {
		t.Fatal(err)
	}
	saved := decodeData[domain.Organizer](t, owner.call("GET", path, "", 200))
	if len(saved.Reservations) != 1 || saved.Reservations[0].ID == "" {
		t.Fatal("missing flight booking")
	}
	want.Reservations[0].ID = saved.Reservations[0].ID
	if !reflect.DeepEqual(saved.Reservations, want.Reservations) {
		t.Fatal("flight booking changed during save")
	}
}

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

func TestOrganizerRemainsWritable(t *testing.T) {
	_, owner, _, id := sharedItinerary(t)
	path := "/api/v1/trips/" + id + "/organizer"
	body := func(count int) string {
		return `{"budget":0,"expenses":[],"packing":[],"destinations":[],"reservations":[` +
			strings.TrimSuffix(strings.Repeat(`{"name":"Suite","date":"2027-01-06","kind":"Hotel"},`, count), ",") + `]}`
	}
	saved := decodeData[domain.Organizer](t, owner.call("PUT", path, body(500), 200))
	saved.Reservations = saved.Reservations[:499]
	raw, _ := json.Marshal(saved)
	next := decodeData[domain.Organizer](t, owner.call("PUT", path, string(raw), 200))
	if len(next.Reservations) != 499 || next.Revision != 2 {
		t.Fatal("large organizer update lost")
	}
	// This compact input fits under 2 MiB, but exceeds that once IDs are assigned.
	owner.call("PUT", path, body(20000), 400)
	owner.call("PUT", path, body(42000), 400)
	owner.call("POST", "/api/v1/trips", tripBody+strings.Repeat(" ", 32<<10), 400)
	after := decodeData[domain.Organizer](t, owner.call("GET", path, "", 200))
	if !reflect.DeepEqual(next, after) {
		t.Fatal("rejected write changed saved reservations")
	}
}

func TestMoveReservationIsPrivateAndAtomic(t *testing.T) {
	_, owner, editor, id := sharedItinerary(t)
	create := func(c client) string {
		return decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201)).ID
	}
	dest, foreign := create(owner), create(editor)
	path := func(trip string) string { return "/api/v1/trips/" + trip + "/organizer" }
	read := func(trip string) domain.Organizer {
		return decodeData[domain.Organizer](t, owner.call("GET", path(trip), "", 200))
	}
	save := func(trip string, o domain.Organizer) domain.Organizer {
		raw, _ := json.Marshal(o)
		return decodeData[domain.Organizer](t, owner.call("PUT", path(trip), string(raw), 200))
	}
	o := read(id)
	o.Reservations = []domain.Reservation{{Name: "Osaka", Date: "2027-01-01", Kind: "Hotel", Reference: "SYNTH"}}
	o = save(id, o)
	booking := o.Reservations[0]
	o.Expenses = append(o.Expenses, domain.Expense{Name: "Deposit", Category: "Stay", Cents: 1550, ReservationID: booking.ID, Travelers: []string{"Ali", "Lee"}})
	o = save(id, o)
	body := func(target string, revision int64) string {
		b, _ := json.Marshal(map[string]any{"destination_trip_id": target, "reservation_id": booking.ID, "revision": revision})
		return string(b)
	}
	move := path(id) + "/move"
	editor.call("POST", move, body(foreign, o.Revision), 404)
	owner.call("POST", move, body(foreign, o.Revision), 404)
	owner.call("POST", move, body(id, o.Revision), 400)
	owner.call("POST", move, body(dest, 0), 409)
	d := read(dest)
	d.Reservations = []domain.Reservation{booking}
	d = save(dest, d)
	owner.call("POST", move, body(dest, o.Revision), 409)
	if !reflect.DeepEqual(o, read(id)) || !reflect.DeepEqual(d, read(dest)) {
		t.Fatal("rejected move wrote changes")
	}
	d.Reservations = []domain.Reservation{{Name: "Flight", Kind: "Flight", Date: "2027-01-01"}}
	d = save(dest, d)
	start := make(chan struct{})
	codes := make(chan int, 8)
	reqBody := body(dest, o.Revision)
	for range cap(codes) {
		go func() {
			req := httptest.NewRequest("POST", move, strings.NewReader(reqBody))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+owner.token)
			w := httptest.NewRecorder()
			<-start
			owner.handler.ServeHTTP(w, req)
			codes <- w.Code
		}()
	}
	close(start)
	results := map[int]int{}
	for range cap(codes) {
		results[<-codes]++
	}
	if results[200] != 1 || results[409] != 7 {
		t.Fatal(results)
	}
	o.Reservations = []domain.Reservation{}
	o.Expenses[0].ReservationID = ""
	o.Revision++
	d.Reservations = append(d.Reservations, booking)
	d.Revision++
	if !reflect.DeepEqual(o, read(id)) || !reflect.DeepEqual(d, read(dest)) {
		t.Fatal("move lost or duplicated data")
	}
}
