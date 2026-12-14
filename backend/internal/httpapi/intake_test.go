package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type plannerTurn struct {
	Brief    intakeBrief
	Question string
	Ready    bool
}

func plannerChat(t *testing.T) func(plannerTurn, string) plannerTurn {
	t.Helper()
	// Simulate only the model's extraction. The real handler chooses each
	// question, carries forward answers and calculates the inclusive end date.
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct{ Prompt string }
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
			return
		}
		_, raw, _ := strings.Cut(request.Prompt, "Input: ")
		var input struct {
			Brief   intakeBrief
			Message string
		}
		if err := json.Unmarshal([]byte(raw), &input); err != nil {
			t.Error(err)
			return
		}
		b := input.Brief
		switch input.Message {
		case "Mammoth":
			b.Destination, b.Timezone = "Denver, CO", "America/Denver"
		case "Mammoth Lakes from Seattle for 4 days":
			b.Destination, b.Timezone = "Mammoth", ""
		case "Mammoth, Arizona":
			b.Destination, b.Timezone = "Mammoth, Arizona", "America/Phoenix"
		case "New York City":
			b.Destination, b.Timezone = "New York", "America/New_York"
		case "NYC":
			b.Destination, b.Timezone = "", ""
		case "Montréal":
			b.Destination, b.Timezone = "Montréal", ""
		case "Kyoto":
			b.Destination = "Kyoto"
			b.Travelers, b.Companion = 2, "Partner" // neither was provided
		case "From Los Angeles":
			b.Origin = "Los Angeles"
			b.Destination = "" // the model dropped an earlier answer
		case "actually lets do korea instead":
			b.Origin = "Korea" // answered the current field instead of correcting the destination
		case "March 30, 2027":
			b.Start = "2027-03-30"
			b.Days, b.End = 7, "2027-04-05" // a start date alone gives no duration
		case "2 people":
			b.Travelers = 2
			b.Companion = "Partner" // a group size gives no relationship
		case "My partner":
			b.Companion = "Partner"
		case "Kyoto, Japan":
			b.Timezone = "Asia/Tokyo"
		case "Change my trip to Lisbon":
			b.Timezone = "Europe/Lisbon"
			b.Travelers, b.Companion = 0, ""
		case "2027-04-10":
			b.Start, b.End, b.Days = "2027-04-10", "2027-04-16", 7
		case "2027-04-12":
			b.End = "2027-04-12"
		case "Kyoto from Seattle, April 10–12, 2027, solo":
			b.Destination, b.Origin, b.Timezone = "Kyoto", "Seattle", "Asia/Tokyo"
			b.Start, b.End = "2027-04-10", "2027-04-12"
			b.Travelers, b.Companion = 1, "Solo"
		}
		response, _ := json.Marshal(b)
		json.NewEncoder(w).Encode(map[string]any{"done": true, "response": string(response)})
	}))
	t.Cleanup(model.Close)
	api := &API{ModelURL: model.URL, ModelName: "test"}
	c := client{t: t, handler: api.Router()}
	return func(turn plannerTurn, message string) plannerTurn {
		t.Helper()
		input, _ := json.Marshal(map[string]any{
			"brief": turn.Brief, "question": turn.Question, "message": message, "today": "2026-12-13",
		})
		return decodeData[plannerTurn](t, c.call("POST", "/api/v1/planner-chat", string(input), http.StatusOK))
	}
}

func TestPlannerDestinationChoice(t *testing.T) {
	ask := plannerChat(t)
	const opening = "Where would you like to go? A city, a country, or even a rough idea is enough."
	for _, tt := range []struct {
		answer, choice, zone string
		want, wantZone       string
	}{
		{"Mammoth", "", "", "Mammoth Lakes", "America/Los_Angeles"},
		{"Mammoth", "Mammoth", "", "Mammoth", ""},
		{"Mammoth, Arizona", "", "", "Mammoth, Arizona", "America/Phoenix"},
		{"New York City", "New York City", "America/New_York", "New York City", "America/New_York"},
		{"NYC", "NYC", "", "NYC", ""},
		{"Montréal", "Montréal", "America/Toronto", "Montréal", "America/Toronto"},
	} {
		turn := ask(plannerTurn{Question: opening, Brief: intakeBrief{Destination: tt.choice, Timezone: tt.zone}}, tt.answer)
		if turn.Brief.Destination != tt.want || turn.Brief.Timezone != tt.wantZone || !strings.HasPrefix(turn.Question, "Where will you be traveling from") {
			t.Errorf("answer %q, chosen %q: got %+v, want %q in %q and departure question", tt.answer, tt.choice, turn, tt.want, tt.wantZone)
		}
		if tt.choice == "Mammoth" {
			next := ask(turn, "From Los Angeles")
			if next.Brief.Destination != tt.choice || !strings.HasPrefix(next.Question, "When would") {
				t.Errorf("lost chosen spelling on next question: %+v", next)
			}
		}
	}
	turn := ask(plannerTurn{Question: opening, Brief: intakeBrief{Destination: "Mammoth Lakes"}}, "Mammoth Lakes from Seattle for 4 days")
	if turn.Brief.Destination != "Mammoth Lakes" || turn.Brief.Timezone != "America/Los_Angeles" || turn.Brief.Origin != "Seattle" || turn.Brief.Days != 4 || !strings.HasPrefix(turn.Question, "When would") {
		t.Errorf("confirmed choice and other details: %+v", turn)
	}
}

func TestPlannerQuestions(t *testing.T) {
	ask := plannerChat(t)
	var turn plannerTurn
	for _, step := range []struct{ message, next string }{
		{"I'm undecided", "Where would you like to go?"},
		{"Kyoto", "Where will you be traveling from for your trip to Kyoto?"},
		{"From Los Angeles", "When would you like your trip to start?"},
		{"March 30, 2027", "How many days would you like to stay, or when would you like to return?"},
		{"three days", "How many people are coming, including you?"},
		{"2 people", "Who’s coming along — a partner, friends, family, or just you?"},
		{"My partner", "Which city or region are you visiting? I need its local time zone."},
		{"Kyoto, Japan", ""},
		{"Change my trip to Lisbon", ""},
	} {
		turn = ask(turn, step.message)
		if step.message == "Kyoto" && (turn.Brief.Travelers != 0 || turn.Brief.Companion != "") {
			t.Errorf("destination alone set travelers: %+v", turn.Brief)
		}
		if turn.Question != step.next || turn.Ready != (step.next == "") {
			t.Fatalf("after %q got %+v, expected next question %q", step.message, turn, step.next)
		}
	}
	want := intakeBrief{
		Destination: "Lisbon", Origin: "Los Angeles", Timezone: "Europe/Lisbon",
		Start: "2027-03-30", End: "2027-04-01", Days: 3, Travelers: 2, Companion: "Partner",
	}
	if turn.Brief != want {
		t.Fatalf("destination correction got %+v, want %+v", turn.Brief, want)
	}
}

func TestPlannerQuestionsDateAndCount(t *testing.T) {
	ask := plannerChat(t)
	trip := intakeBrief{Destination: "Kyoto", Origin: "Seattle", Timezone: "Asia/Tokyo"}
	start := ask(plannerTurn{Brief: trip, Question: "When would you like your trip to start?"}, "2027-04-10")
	if start.Brief.End != "" || start.Brief.Days != 0 || !strings.HasPrefix(start.Question, "How many days") {
		t.Fatalf("single ISO date inferred a stay: %+v", start)
	}
	for _, reply := range []string{"3", "2027-04-12"} {
		dates := ask(start, reply)
		if dates.Brief.Start != "2027-04-10" || dates.Brief.End != "2027-04-12" || dates.Brief.Days != 3 || !strings.HasPrefix(dates.Question, "How many people") {
			t.Fatalf("after %q got %+v", reply, dates)
		}
		party := ask(dates, "2")
		if party.Brief.Travelers != 2 || !strings.HasPrefix(party.Question, "Who’s coming") {
			t.Fatalf("numeric headcount: %+v", party)
		}
	}
	complete := ask(plannerTurn{}, "Kyoto from Seattle, April 10–12, 2027, solo")
	if !complete.Ready || complete.Brief.Days != 3 || complete.Brief.Travelers != 1 || complete.Brief.Companion != "Solo" {
		t.Fatalf("combined answers: %+v", complete)
	}
}

func TestPlannerDepartureAndSolo(t *testing.T) {
	ask := plannerChat(t)
	trip := plannerTurn{
		Brief:    intakeBrief{Destination: "Tokyo", Timezone: "Asia/Tokyo", Days: 5},
		Question: "Where will you be traveling from for your trip to Tokyo?",
	}
	origin := ask(trip, "LA")
	if origin.Brief.Origin != "Los Angeles" || origin.Brief.Destination != "Tokyo" || !strings.HasPrefix(origin.Question, "When would") {
		t.Errorf("departure abbreviation repeated a question or replaced destination: %+v", origin)
	}
	origin.Brief.Origin = "Los Angeles"
	dates := ask(origin, "2027-04-10")
	for _, message := range []string{"1", "just me", "Solo", "I am traveling alone", "Myself."} {
		turn := ask(dates, message)
		if !turn.Ready || turn.Brief.End != "2027-04-14" || turn.Brief.Travelers != 1 || turn.Brief.Companion != "Solo" {
			t.Errorf("after %q, repeated an answered question or lost trip details: %+v", message, turn)
		}
	}

	// A traveler may already be stuck on the redundant question in a restored tab.
	dates.Brief.Travelers = 1
	dates.Question = "Who’s coming along — a partner, friends, family, or just you?"
	solo := ask(dates, "just me")
	if !solo.Ready || solo.Brief.Companion != "Solo" {
		t.Errorf("could not resolve a previous solo loop: %+v", solo)
	}
	group := ask(solo, "actually theres 5 of us now")
	if group.Brief.Travelers != 5 || group.Brief.Companion != "" || !strings.HasPrefix(group.Question, "Who’s coming") {
		t.Errorf("changed headcount still traveling solo: %+v", group)
	}
}

func TestPlannerTomorrow(t *testing.T) {
	ask := plannerChat(t)
	trip := plannerTurn{Brief: intakeBrief{
		Destination: "Tokyo", Origin: "Seattle", Timezone: "Asia/Tokyo",
		Start: "2027-03-04", End: "2027-03-08", Days: 5, Travelers: 1, Companion: "Solo",
	}}
	// The request's local calendar date is Dec 13, 2026.
	moved := ask(trip, "move it to tomorrow")
	if !moved.Ready || moved.Brief.Start != "2026-12-14" || moved.Brief.End != "2026-12-18" {
		t.Errorf("got %+v, expected five days from tomorrow", moved)
	}
}

func TestPlannerDestinationChangeDuringDepartureQuestion(t *testing.T) {
	ask := plannerChat(t)
	trip := plannerTurn{
		Brief:    intakeBrief{Destination: "Japan", Timezone: "Asia/Tokyo", Days: 7},
		Question: "Where will you be traveling from for your trip to Japan?",
	}
	changed := ask(trip, "actually lets do korea instead")
	if changed.Brief != (intakeBrief{Destination: "Korea", Days: 7}) ||
		changed.Question != "Where will you be traveling from for your trip to Korea?" {
		t.Errorf("destination change misread as departure: %+v", changed)
	}
}

func TestPlannerGroupDuration(t *testing.T) {
	ask := plannerChat(t)
	for _, c := range []struct {
		message, destination string
		days                 int
	}{
		{"Plan a 4-day Las Vegas trip for 6 friends.", "Las Vegas", 4},
		{"Plan a two-week trip for six friends", "", 14},
	} {
		group := ask(plannerTurn{}, c.message)
		if group.Brief.Destination != c.destination || group.Brief.Days != c.days || group.Brief.Travelers != 6 || group.Brief.Companion != "Friends" {
			t.Errorf("lost a duration or group after %q: %+v", c.message, group.Brief)
		}
	}
}
