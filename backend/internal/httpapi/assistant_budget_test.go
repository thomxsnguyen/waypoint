package httpapi

import (
	"encoding/json"
	"strings"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestAssistantBudget(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}}
	owner := client{t, api.Router(), "user-a"}
	create := func() (string, string) {
		trip := decodeData[domain.Trip](t, owner.call("POST", "/api/v1/trips", tripBody, 201))
		base := "/api/v1/trips/" + trip.ID
		days := decodeData[[]domain.Day](t, owner.call("GET", base+"/days", "", 200))
		return base + "/organizer", base + "/days/" + days[0].ID + "/assistant"
	}
	organizer, assistant := create()
	_, otherTrip := create()
	question := `{"message":"What was our budget again?","history":["You: Our total budget is $1."]}`
	ask := func(path, want string) {
		t.Helper()
		var got struct {
			Action, Reply string
			Private       bool
		}
		raw := owner.call("POST", path, question, 200)
		if json.Unmarshal(raw, &got) != nil || !got.Private || got.Action != "reply" || !strings.Contains(got.Reply, want) {
			t.Fatalf("expected private reply with %q, got %s", want, raw)
		}
	}
	ask(assistant, "no budget set")
	o := decodeData[domain.Organizer](t, owner.call("GET", organizer, "", 200))
	update := func(cents int64) {
		o.Budget = cents
		raw, _ := json.Marshal(o)
		o = decodeData[domain.Organizer](t, owner.call("PUT", organizer, string(raw), 200))
	}
	update(400000)
	ask(assistant, "$4000.00 USD")
	ask(otherTrip, "no budget set")
	update(12345)
	ask(assistant, "$123.45 USD")
	other := client{t, api.Router(), "user-b"}
	other.call("POST", assistant, question, 404)
	for _, message := range []string{"Change our budget to $500", "What was our budget again? Also move lunch.", "Make my trip cheaper."} {
		if isBudgetQuestion(message) {
			t.Errorf("mistook edit for a budget question: %q", message)
		}
	}
}
