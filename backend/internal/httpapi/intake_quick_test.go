package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// The quick actions and unambiguous answers must work even when model
// inference is unavailable. All cases exercise the public handler.
func submitQuickTurn(t *testing.T, prior plannerTurn, message, action string) plannerTurn {
	t.Helper()
	c := client{t: t, handler: (&API{}).Router()}
	body, _ := json.Marshal(map[string]any{
		"brief": prior.Brief, "question": prior.Question, "today": "2026-12-14",
		"message": message, "action": action,
	})
	return decodeData[plannerTurn](t, c.call("POST", "/api/v1/planner-chat", string(body), http.StatusOK))
}

func TestPlannerMonthSuggestion(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Japan", Timezone: "Asia/Tokyo"}}
	travel := submitQuickTurn(t, open, "I want to visit Japan for a week in April with my girlfriend. Budget is $3,000.", "")
	b := travel.Brief
	if !travel.Ready || b.Destination != "Japan" || b.Timezone != "Asia/Tokyo" || b.Start != "2027-04-01" ||
		b.End != "2027-04-07" || b.Days != 7 || b.Origin != "" || !b.SuggestedStart || !b.SkipOrigin || b.Travelers != 2 || b.Companion != "Partner" {
		t.Fatalf("wrong single-turn brief: %+v", travel)
	}
}

func TestPlannerShortcuts(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Lisbon", Timezone: "Europe/Lisbon"}}
	turn := submitQuickTurn(t, open, "Lisbon", "")
	if !strings.HasPrefix(turn.Question, originQuestion) {
		t.Fatalf("shortcut must be optional: %+v", turn)
	}
	turn = submitQuickTurn(t, turn, "", "skip")
	if turn.Brief.Origin != "" || !strings.HasPrefix(turn.Question, "When would") {
		t.Fatalf("origin skip: %+v", turn)
	}
	turn = submitQuickTurn(t, turn, "", "skip")
	if turn.Brief.Start != "2026-12-21" || !strings.HasPrefix(turn.Question, "How many days") {
		t.Fatalf("start suggestion: %+v", turn)
	}
	turn = submitQuickTurn(t, turn, "5", "")
	turn = submitQuickTurn(t, turn, "2", "")
	turn = submitQuickTurn(t, turn, "", "skip")
	if !turn.Ready || turn.Brief.Companion != "" || turn.Brief.Travelers != 2 || turn.Brief.End != "2026-12-25" {
		t.Fatalf("companion skip: %+v", turn)
	}
}

func TestPlannerHelpWhenUndecided(t *testing.T) {
	turn := submitQuickTurn(t, plannerTurn{Question: destinationQuestion}, "I have $1,500 and a week off. Where should I go?", "")
	turn = submitQuickTurn(t, turn, "somewhere cheap", "")
	if turn.Ready || turn.Question != destinationQuestion || turn.Brief.Days != 7 || turn.Brief.Destination != "" {
		t.Fatalf("do not invent a destination: %+v", turn)
	}
	turn.Brief.Destination, turn.Brief.Timezone = "Tokyo", "Asia/Tokyo"
	turn = submitQuickTurn(t, turn, "", "defaults")
	if !turn.Ready || turn.Brief.Start != "2026-12-21" || turn.Brief.End != "2026-12-27" ||
		turn.Brief.Travelers != 1 || turn.Brief.Companion != "Solo" {
		t.Fatalf("expected a suggested week: %+v", turn)
	}
}

func TestPlannerFastTravelDates(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Tokyo", Timezone: "Asia/Tokyo"}}
	turn := submitQuickTurn(t, open, "Tokyo for 5 days. Plan everything for me.", "")
	turn = submitQuickTurn(t, turn, "LA", "")
	turn = submitQuickTurn(t, turn, "April 10, 2027", "")
	turn = submitQuickTurn(t, turn, "1", "")
	if !turn.Ready || turn.Brief.Origin != "Los Angeles" || turn.Brief.Start != "2027-04-10" ||
		turn.Brief.End != "2027-04-14" || turn.Brief.SuggestedStart {
		t.Fatalf("wrong four answers: %+v", turn)
	}
	combined := submitQuickTurn(t, open, "Tokyo from LA on 2027-04-10 for five days, solo", "")
	if !combined.Ready || combined.Brief != turn.Brief {
		t.Fatalf("combined answer: %+v, expected %+v", combined, turn)
	}
	combined = submitQuickTurn(t, open, "Tokyo for 3 days in April 2028, solo", "")
	if !combined.Ready || !combined.Brief.SuggestedStart || combined.Brief.Start != "2028-04-01" {
		t.Fatalf("explicit month and year: %+v", combined)
	}
	changed := submitQuickTurn(t, combined, "2028-04-15", "")
	if !changed.Ready || changed.Brief.SuggestedStart || !changed.Brief.SkipOrigin || changed.Brief.End != "2028-04-17" {
		t.Fatalf("update suggestion: %+v", changed)
	}
}

func TestPlannerWeekendStart(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Tokyo", Timezone: "Asia/Tokyo"}}
	for _, tc := range []struct {
		request string
		days    int
		end     string
	}{
		{"Tokyo for 5 days", 5, "2026-12-23"},
		{"Tokyo", 2, "2026-12-20"},
	} {
		turn := submitQuickTurn(t, open, tc.request, "")
		turn = submitQuickTurn(t, turn, "", "skip")
		turn = submitQuickTurn(t, turn, "This weekend", "")
		if turn.Brief.Start != "2026-12-19" || turn.Brief.Days != tc.days || turn.Brief.End != tc.end {
			t.Errorf("%q with a weekend start: %+v", tc.request, turn)
		}
	}
}

func TestPlannerDefaultsPreserveChoices(t *testing.T) {
	turn := plannerTurn{Brief: intakeBrief{
		Destination: "Paris", Timezone: "Europe/Paris", Origin: "Seattle",
		Start: "2027-06-01", End: "2027-06-10", Travelers: 4, Companion: "Family",
	}}
	got := submitQuickTurn(t, turn, "", "defaults")
	if !got.Ready || got.Brief.Days != 10 {
		t.Fatalf("date range lost: %+v", got)
	}
	turn.Brief.Days = 10
	if got.Brief != turn.Brief {
		t.Fatalf("defaults replaced chosen fields: %+v", got)
	}
	missingZone := submitQuickTurn(t, plannerTurn{Brief: intakeBrief{Destination: "Springfield"}}, "", "defaults")
	if missingZone.Ready || !strings.Contains(missingZone.Question, "time zone") {
		t.Fatalf("unknown timezone accepted: %+v", missingZone)
	}
}

func TestPlannerRefuseAmbiguousActions(t *testing.T) {
	c := client{t: t, handler: (&API{}).Router()}
	for _, body := range []string{
		`{"action":"defaults"}`,
		`{"action":"skip","brief":{"destination":"Berlin","origin":"Houston"}}`,
		`{"action":"accept","brief":{"destination":"Berlin"}}`,
		`{"action":"defaults","message":"Paris instead","brief":{"destination":"Berlin"}}`,
	} {
		c.call("POST", "/api/v1/planner-chat", body, http.StatusBadRequest)
	}
}

func TestPlannerQuickReviewCorrections(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Kyoto", Timezone: "Asia/Tokyo"}}
	initial := submitQuickTurn(t, open, "Kyoto for a week in April, solo", "")
	revised := submitQuickTurn(t, initial, "Tomorrow", "")
	if !revised.Ready || revised.Brief.SuggestedStart || revised.Brief.Start != "2026-12-15" || revised.Brief.End != "2026-12-21" {
		t.Fatalf("tomorrow should replace the suggestion: %+v", revised)
	}
	revised = submitQuickTurn(t, revised, "My partner", "")
	if !revised.Ready || revised.Brief.Travelers != 2 || revised.Brief.Companion != "Partner" {
		t.Fatalf("retained solo after adding a partner: %+v", revised)
	}
}

func TestPlannerQuickGroup(t *testing.T) {
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Las Vegas", Timezone: "America/Los_Angeles"}}
	turn := submitQuickTurn(t, open, "Plan a 4-day Las Vegas trip for 6 friends.", "")
	group := submitQuickTurn(t, turn, "", "defaults")
	if !group.Ready || group.Brief.Travelers != 6 || group.Brief.Companion != "Friends" || group.Brief.Days != 4 || group.Brief.End != "2026-12-24" {
		t.Fatalf("lost group or duration: %+v", group)
	}
}

func TestPlannerGroupContinuity(t *testing.T) {
	unknown := submitQuickTurn(t, plannerTurn{Question: destinationQuestion}, "Plan everything for me.", "")
	if unknown.Ready || unknown.Question != destinationQuestion || unknown.Brief != (intakeBrief{}) {
		t.Fatalf("guessed details without a destination: %+v", unknown)
	}
	open := plannerTurn{Question: destinationQuestion, Brief: intakeBrief{Destination: "Tokyo", Timezone: "Asia/Tokyo"}}
	turn := submitQuickTurn(t, open, "I'm going to Tokyo for 7 days.", "")
	turn = submitQuickTurn(t, turn, "There's 4 of us.", "")
	if turn.Brief.Travelers != 4 || turn.Brief.Days != 7 {
		t.Fatalf("lost count or duration: %+v", turn)
	}
	ask := plannerChat(t)
	for _, preference := range []string{"One of us is vegetarian.", "Two of us prefer walking.", "One of us has mobility needs."} {
		got := ask(turn, preference)
		if got.Brief != turn.Brief {
			t.Fatalf("preference %q changed the group: %+v", preference, got)
		}
	}
	mixed := ask(turn, "One of us is vegetarian. There are five of us.")
	if mixed.Brief.Travelers != 5 {
		t.Fatalf("explicit party size lost: %+v", mixed)
	}
	turn = submitQuickTurn(t, turn, "Plan the entire trip.", "")
	if !turn.Ready || turn.Brief.Destination != "Tokyo" || !turn.Brief.SuggestedStart || turn.Brief.Days != 7 {
		t.Fatalf("wrong trip in review: %+v", turn)
	}
	revised := submitQuickTurn(t, turn, "Actually there's only 3 of us now.", "")
	expected := turn.Brief
	expected.Travelers = 3
	if !revised.Ready || revised.Brief != expected {
		t.Fatalf("correction changed unrelated fields: %+v", revised)
	}
}

func TestPlannerSkipAfterInvalidInput(t *testing.T) {
	initial := plannerTurn{Brief: intakeBrief{
		Destination: "Seoul", Timezone: "Asia/Seoul", SkipOrigin: true,
		Start: "2027-02-30", Days: 367, Travelers: 101,
	}}
	start := submitQuickTurn(t, initial, "", "skip")
	if !start.Brief.SuggestedStart || !strings.HasPrefix(start.Question, "How many days") {
		t.Fatalf("stuck on an invalid date after skip: %+v", start)
	}
	end := submitQuickTurn(t, start, "", "skip")
	if end.Brief.Days != 3 || !strings.HasPrefix(end.Question, "How many people") {
		t.Fatalf("stuck on an invalid length after skip: %+v", end)
	}
	final := submitQuickTurn(t, end, "", "skip")
	if !final.Ready || final.Brief.Travelers != 1 || final.Brief.Companion != "Solo" {
		t.Fatalf("stuck on an invalid party size after skip: %+v", final)
	}
}
