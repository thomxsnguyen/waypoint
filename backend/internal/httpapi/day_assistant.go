package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
	"waypoint/internal/store"

	"waypoint/internal/domain"
)

type assistantIntent struct {
	Search  string `json:"search"`
	Action  string `json:"action"`
	Stop    int    `json:"stop"`
	Start   string `json:"start"`
	Minutes int    `json:"minutes"`
}

func (a *API) dayAssistant(w http.ResponseWriter, r *http.Request) error {
	days, err := a.Store.Days(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	var day *domain.Day
	for i := range days {
		if days[i].ID == r.PathValue("day") {
			day = &days[i]
			break
		}
	}
	if day == nil {
		return domain.Invalid("Choose a day in this trip.")
	}
	var in struct {
		History  []string `json:"history"`
		Message  string   `json:"message"`
		Names    []string `json:"names"`
		IDs      []string `json:"ids"`
		Previous string   `json:"previous"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if len(in.IDs) != len(day.Activities) || len(in.Names) != len(day.Activities) {
		return domain.Invalid("Your day changed. Refresh the itinerary and ask again.")
	}
	if len(day.Activities) > 20 {
		return domain.Invalid("The assistant supports days with up to 20 stops.")
	}
	if strings.TrimSpace(in.Message) == "" || utf8.RuneCountInString(in.Message) > 500 {
		return domain.Invalid("Enter a request of up to 500 characters.")
	}
	previous := 0
	for i, act := range day.Activities {
		if in.IDs[i] != act.ID {
			return domain.Invalid("Your stops changed. Refresh the itinerary and ask again.")
		}
		if utf8.RuneCountInString(in.Names[i]) > 150 {
			return domain.Invalid("Place name is too long.")
		}
		if act.ID == in.Previous {
			previous = i + 1
		}
	}
	if a.ModelURL == "" || a.ModelName == "" {
		return &domain.Error{Status: 503, Code: "MODEL_UNAVAILABLE", Message: "The trip assistant is offline."}
	}
	if !a.allow(r.Context(), "assistant:"+user(r), 1, 8) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Try again in a minute."}
	}
	if dayPlanRequest.MatchString(in.Message) {
		return a.planDay(w, r, in.Message, *day, days)
	}
	if len(in.History) > 6 {
		return domain.Invalid("Conversation context is too long.")
	}
	for _, line := range in.History {
		if len(line) > 2000 {
			return domain.Invalid("Conversation context is too long.")
		}
	}
	contextJSON, _ := json.Marshal(map[string]any{"stops_in_order": in.Names, "previous_stop_number": previous, "request": in.Message, "recent_traveler_requests": in.History})
	prompt := `Classify the latest traveler request, using recent requests to resolve follow-ups and typos ("skip resort" can mean ski resort). swap = replace one visit to make room for the previously requested activity, select the specified stop or choose a single candidate when traveler delegates. full_day = explicitly spend the whole day at a single new activity. For both, search is the desired new venue or activity (never the old stop), otherwise empty. For vague requests without a known new activity choose help. For full_day use start and minutes only if explicitly requested. plan = request to build, book or plan a day of visits. add = request to include a new activity or venue in the selected day, even if phrased as a schedule change or misspelled. schedule = a question about the itinerary. edit = explicit request to change one existing stop's start time or duration. help = anything else, ambiguous target, or unsupported change. Number stops from 1. "it" can refer to previous_stop_number. Use stop 0 for the whole schedule. For edit, start is HH:MM only when requested, otherwise ""; minutes is a requested duration only, otherwise 0. Examples:
"Can you plan a day from 9am to 5pm?" => {"action":"plan","stop":0,"start":"","minutes":0}
"Include a ski resort" => {"action":"add","stop":0,"start":"","minutes":0}
"Move the first stop to 9am" => {"action":"edit","stop":1,"start":"09:00","minutes":0}
"Spend an hour at the second stop" => {"action":"edit","stop":2,"start":"","minutes":60}
"What is planned today?" => {"action":"schedule","stop":0,"start":"","minutes":0}
When the last traveler request was to add a venue and the new request says "modify the schedule stop if needed" or "change the existing", that grants discretion to swap one stop. Return swap, a valid stop number and the prior requested venue as search. If they ask for the "full time" or "ful time" at that activity, return full_day and its search. Example follow-up after asking for a pottery studio: "modify existing if needed" => {"search":"pottery studio","action":"swap","stop":1,"start":"","minutes":0}. Never invent missing values. Input: ` + string(contextJSON)
	schema := json.RawMessage(`{"type":"object","properties":{"search":{"type":"string"},"action":{"type":"string","enum":["plan","add","swap","full_day","schedule","edit","help"]},"stop":{"type":"integer","minimum":0,"maximum":20},"start":{"type":"string"},"minutes":{"type":"integer","minimum":0,"maximum":1440}},"required":["search","action","stop","start","minutes"],"additionalProperties":false}`)
	raw, err := a.generateText(r.Context(), prompt, schema)
	if err != nil {
		return err
	}
	var out assistantIntent
	if json.Unmarshal([]byte(raw), &out) != nil || out.Stop < 0 || out.Stop > len(day.Activities) {
		return domain.Invalid("Please name one stop or ask to see the schedule.")
	}
	if out.Action == "swap" || out.Action == "full_day" {
		if len(strings.TrimSpace(out.Search)) < 2 || len(out.Search) > 200 {
			return domain.Invalid("Which place or activity should replace the existing visit?")
		}
		remove := day.Activities
		start, minutes := "09:00", 480
		if out.Action == "swap" {
			if out.Stop < 1 {
				return domain.Invalid("Which existing stop should I replace?")
			}
			target := day.Activities[out.Stop-1]
			remove = []domain.Activity{target}
			minutes = target.DurationMinutes
			if target.StartTime != nil {
				start = *target.StartTime
			}
		} else {
			if out.Start != "" {
				start = out.Start
			}
			if out.Minutes > 0 {
				minutes = out.Minutes
			}
		}
		t, e := time.Parse("15:04", start)
		if e != nil || minutes < 1 || t.Hour()*60+t.Minute()+minutes > 1440 {
			return domain.Invalid("Choose a visit window within the selected day.")
		}
		trip, e := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
		if e != nil {
			return e
		}
		if e = a.providerBudget(r, 1); e != nil {
			return e
		}
		matches, e := a.Places.Search(r.Context(), out.Search, trip.Destination)
		if e != nil {
			return e
		}
		if len(matches) == 0 {
			return domain.Invalid("No matching venue was found. Try a resort name.")
		}
		place := matches[0]
		visit := store.PlannedVisit{ProviderID: place.ProviderPlaceID, Name: place.Name, Start: start, Minutes: minutes}
		finish := t.Hour()*60 + t.Minute() + minutes
		write(w, 200, map[string]any{"action": "plan", "day_id": day.ID, "date": day.Date, "start": start, "end": fmt.Sprintf("%02d:%02d", finish/60, finish%60), "visits": []store.PlannedVisit{visit}, "remove": remove})
		return nil
	}
	if out.Action == "add" {
		return a.buildDay(w, r, in.Message, *day, days, addVisit)
	}
	if out.Action == "plan" {
		return a.planDay(w, r, in.Message, *day, days)
	}
	if out.Action == "edit" {
		if out.Stop == 0 || out.Minutes < 0 || out.Minutes > 1440 || (out.Start == "" && out.Minutes == 0) {
			return domain.Invalid("Specify a stop and its new start time or duration.")
		}
		if out.Start != "" {
			if _, err := time.Parse("15:04", out.Start); err != nil || len(out.Start) != 5 {
				return domain.Invalid("Please specify a start time such as 14:30.")
			}
		}
	} else if out.Action != "schedule" && out.Action != "help" {
		return domain.Invalid("Please rephrase your request.")
	}
	write(w, 200, out)
	return nil
}
