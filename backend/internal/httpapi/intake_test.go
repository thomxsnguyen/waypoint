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
