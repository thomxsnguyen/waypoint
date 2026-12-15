package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

type assistantIntent struct {
	Reply   string `json:"reply"`
	Search  string `json:"search"`
	Action  string `json:"action"`
	Stop    int    `json:"stop"`
	Start   string `json:"start"`
	Minutes int    `json:"minutes"`
}

var (
	multiAction  = regexp.MustCompile(`\b(?:replace|move|shift|remove|swap|change|add|delete)\b.+(?:,|\band\b|\bthen\b)\s+(?:then )?(?:move|shift|replace|reorganize|recalculate|change|remove|delete|swap|add|make)\b`)
	claimedWrite = regexp.MustCompile(`(?i)\b(?:(?:i|we)(?:['’]ve| have)? (?:just |already )?|(?:has|have) been |successfully )(?:updated|moved|added|saved|removed|deleted|booked|changed|replaced|rescheduled|cancelled|canceled|reorganized|adjusted|reordered)\b|^done[.! ]`)
	swapDays     = regexp.MustCompile(`\b(?:swap|switch|exchange|trade|flip) (?:the )?days? \d+\b`)
	comparePrice = regexp.MustCompile(`\b(?:cheaper|less expensive|more affordable|lower[- ]cost)\b`)
	flightChange = regexp.MustCompile(`\bflight\b.*\b(?:delayed|rescheduled|cancell?ed|moved)\b`)
	bookingEdit  = regexp.MustCompile(`\b(?:change|replace|cancel|switch|move|reschedule|update|swap) (?:my |our |the |a )?(?:hotel|accommodation|booking|reservation|flight)\b`)
	scopeOnly    = regexp.MustCompile(`^(?:(?:can|could|would) you )?(?:please )?(?:only |just )?(?:change|modify|edit|adjust|replan) (?:only |just )?(?:the |my )?(?:afternoon|evening|morning)(?: only)?$`)
	timingCue    = regexp.MustCompile(`(?i)\b(?:\d{1,2}:\d{2}|\d{1,4}\s*(?:am|pm|h|m|hours?|minutes?|mins?|hrs?)|noon|midnight|earlier|later|longer|shorter|hours?|minutes?|mins?|hrs?)\b`)
	removeStop   = regexp.MustCompile(`^(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:remove|delete|drop|take out)\b`)
	replacement  = regexp.MustCompile(`\b(?:add|replace|include|swap|instead|with)\b`)
	moveDay      = regexp.MustCompile(`\b(?:move|reschedule|push|shift)\b.*\b(?:to|for|until|on) (?:tomorrow|(?:the )?next day|day \d+)\b`)
	dayNumber    = regexp.MustCompile(`(?:^|\b(?:plan|edit|change|make|adjust|replan|on|for) )day (\d{1,3})\b`)
	undoChange   = regexp.MustCompile(`\bundo(?: (?:it|that|this|the last change|my last edit))?$`)
	explicitMove = regexp.MustCompile(`(?i)^(?:(?:can|could|would) (?:you|u) |please )?(?:move|change|reschedule|set|shift) (?:the )?(first|second|third|fourth|fifth|\d{1,2}(?:st|nd|rd|th)) (?:stop|visit|activity) (?:to|at) ((?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)|(?:[01]\d|2[0-3]):[0-5]\d)[.!?]*$`)
	swapCue      = regexp.MustCompile(`(?i)\b(?:swap|replace|substitute|instead|switch|trade|make room|change|modify|exchange)\b`)
	fullDayCue   = regexp.MustCompile(`(?i)\b(?:whole|entire|all|full?) (?:day|time)\b`)
)

// A complete timing request doesn't need the model to infer an intent from
// unrelated earlier turns. The normal preview and approval are still required.
func directMove(message string) (assistantIntent, bool) {
	match := explicitMove.FindStringSubmatch(strings.TrimSpace(message))
	if match == nil {
		return assistantIntent{}, false
	}
	n := map[string]int{"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5}[strings.ToLower(match[1])]
	if n == 0 {
		n, _ = strconv.Atoi(match[1][:len(match[1])-2])
	}
	start := match[2]
	if strings.HasSuffix(strings.ToLower(start), "m") {
		start = planClock(start)
	}
	return assistantIntent{Action: "edit", Stop: n, Start: start}, true
}

// The assistant can propose changes to one selected day. Keep unsupported
// actions out of the model's replacement and timing classifications.
func dayGuidance(request, selected string, days []domain.Day) string {
	message := strings.ToLower(strings.TrimRight(strings.TrimSpace(request), ".!?"))
	switch {
	case multiAction.MatchString(message) && !(removeStop.MatchString(message) && strings.HasSuffix(message, " instead")):
		return "I can preview one change at a time. Which should I handle first? Your itinerary is unchanged."
	case swapDays.MatchString(message):
		return "I can edit one day at a time. To move visits between days, choose Edit on each activity and change its Itinerary day."
	case comparePrice.MatchString(message) && swapCue.MatchString(message):
		return "I don’t have verified prices to compare. What type of lower-cost stop would you prefer, such as a park or market?"
	case flightChange.MatchString(message):
		return "Update the flight times in Organizer first. I can then plan around the new times and airport transfers."
	case bookingEdit.MatchString(message):
		return "For a booking change, contact the provider first. You can update the saved details in Organizer once confirmed."
	case scopeOnly.MatchString(message):
		return "Which stop in that part of the day should I change, and how?"
	case removeStop.MatchString(message) && !replacement.MatchString(message):
		return "To delete a stop, open Trip planner and choose Remove on its activity card. I haven’t changed your schedule."
	case moveDay.MatchString(message):
		return "To move a stop to another day, open Trip planner, choose Edit on the activity and change its Itinerary day."
	case undoChange.MatchString(message):
		return "If you just changed a time, choose Undo timing edit in this chat. Other changes can be edited in Trip planner."
	}
	if match := dayNumber.FindStringSubmatch(message); match != nil {
		n, _ := strconv.Atoi(match[1])
		if n < 1 || n > len(days) {
			return fmt.Sprintf("This trip has %d days. Which day did you mean?", len(days))
		}
		if days[n-1].ID != selected {
			return fmt.Sprintf("Open Trip planner and select Day %d to make changes there. I haven’t changed this day.", n)
		}
	}
	return ""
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
		if utf8.RuneCountInString(in.Names[i]) > 200 {
			return domain.Invalid("Place name is too long.")
		}
		if act.Name != "" {
			in.Names[i] = act.Name
		}
		if act.ID == in.Previous {
			previous = i + 1
		}
	}
	if isBudgetQuestion(in.Message) {
		return a.replyBudget(w, r)
	}
	if reply := dayGuidance(in.Message, day.ID, days); reply != "" {
		write(w, 200, map[string]string{"action": "reply", "reply": reply})
		return nil
	}
	if edit, ok := directMove(in.Message); ok {
		if edit.Stop < 1 || edit.Stop > len(day.Activities) {
			return domain.Invalid("Please choose a stop from this day.")
		}
		return a.previewTiming(w, r, day, edit)
	}
	if intent, ok := namedRequest(in.Message, in.Names, previous); ok {
		if intent.Action == "edit" {
			return a.previewTiming(w, r, day, intent)
		}
		write(w, 200, intent)
		return nil
	}
	switch strings.ToLower(strings.TrimRight(strings.TrimSpace(in.Message), ".!?")) {
	case "show my schedule", "show today's schedule", "show the schedule", "what's on my itinerary", "what is my schedule":
		lines := make([]string, 0, len(day.Activities))
		for i, stop := range day.Activities {
			start := "Flexible start"
			if stop.StartTime != nil {
				start = *stop.StartTime
			}
			lines = append(lines, fmt.Sprintf("%d. %s · %s · %d min", i+1, in.Names[i], start, stop.DurationMinutes))
		}
		if len(lines) == 0 {
			lines = append(lines, "There are no stops scheduled for this day yet.")
		}
		write(w, 200, map[string]string{"action": "reply", "reply": strings.Join(lines, "\n")})
		return nil
	}
	visit, clarification, direct := requestedVisit(in.Message, in.Names, *day)
	if clarification != "" {
		write(w, 200, map[string]string{"action": "reply", "reply": clarification})
		return nil
	}
	preflight := beforeFlightRequest.MatchString(strings.TrimSpace(in.Message))
	if !direct && !preflight && (a.ModelURL == "" || a.ModelName == "") {
		return &domain.Error{Status: 503, Code: "MODEL_UNAVAILABLE", Message: "The trip assistant is offline."}
	}
	if !a.allow(r.Context(), "assistant:"+user(r), 1, 8) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Try again in a minute."}
	}
	if len(in.History) > 6 {
		return domain.Invalid("Conversation context is too long.")
	}
	for _, line := range in.History {
		if len(line) > 2000 {
			return domain.Invalid("Conversation context is too long.")
		}
	}
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	if direct || preflight {
		if a.Places == nil {
			return domain.Invalid("Place search is unavailable. Please try again later.")
		}
		if preflight {
			return a.scheduleDay(w, r, trip, day, days, beforeFlight, daySpec{Search: "top attractions"})
		}
		return a.scheduleDay(w, r, trip, day, days, addVisit, visit)
	}
	if planAroundBookings.MatchString(in.Message) {
		schedule, err := a.Store.ReservationSchedule(r.Context(), user(r), day.ID)
		if err != nil {
			return err
		}
		if schedule.Incomplete {
			write(w, 200, map[string]string{"action": "reply", "reply": "Some flight details are incomplete. Check the dates, times and airports in Organizer before planning around your flights."})
			return nil
		}
		return a.buildDay(w, r, trip, in.Message, *day, days, previewDay, in.History)
	}
	if dayPlanRequest.MatchString(in.Message) {
		return a.buildDay(w, r, trip, in.Message, *day, days, previewDay, in.History)
	}
	schedule := make([]map[string]any, len(day.Activities))
	for i, act := range day.Activities {
		schedule[i] = map[string]any{"name": in.Names[i], "start": act.StartTime, "duration_minutes": act.DurationMinutes}
		if act.StartTime != nil {
			if t, e := time.Parse("15:04", *act.StartTime); e == nil {
				schedule[i]["end"] = t.Add(time.Duration(act.DurationMinutes) * time.Minute).Format("15:04")
			}
		}
	}
	contextJSON, _ := json.Marshal(map[string]any{"trip": currentTripContext(trip, *day), "stops_in_order": schedule, "previous_stop_number": previous, "request": in.Message, "recent_conversation": in.History})
	prompt := `Classify the latest traveler request, using recent requests to resolve follow-ups and typos ("skip resort" can mean ski resort). swap = replace one visit to make room for the previously requested activity, select the specified stop or choose a single candidate when traveler delegates. full_day = explicitly spend the whole day at a single new activity. For both, search is the desired new venue or activity (never the old stop), or for find/add use the place search phrase. For vague requests without a known new activity choose help. For full_day use start and minutes only if explicitly requested. plan = request to build, book or plan a day of visits. add = request to include a new activity or venue in the selected day, even if phrased as a schedule change or misspelled. schedule = a question about the itinerary. edit = explicit request to change one existing stop's start time or duration. help = anything else, ambiguous target, or unsupported change. Number stops from 1. "it" can refer to previous_stop_number. Use stop 0 for the whole schedule. For edit, start is HH:MM only when requested, otherwise ""; minutes is a requested duration only, otherwise 0. Examples:
"Can you plan a day from 9am to 5pm?" => {"action":"plan","stop":0,"start":"","minutes":0}
"Include a ski resort" => {"action":"add","stop":0,"start":"","minutes":0}
"Move the first stop to 9am" => {"action":"edit","stop":1,"start":"09:00","minutes":0}
"Spend an hour at the second stop" => {"action":"edit","stop":2,"start":"","minutes":60}
"What is planned today?" => {"action":"schedule","stop":0,"start":"","minutes":0}
When the last traveler request was to add a venue and the new request says "modify the schedule stop if needed" or "change the existing", that grants discretion to swap one stop. Return swap, a valid stop number and the prior requested venue as search. If they ask for the "full time" or "ful time" at that activity, return full_day and its search. Example follow-up after asking for a pottery studio: "modify existing if needed" => {"search":"pottery studio","action":"swap","stop":1,"start":"","minutes":0}. find = traveler asks to find, recommend or compare places; this is a read-only lookup even if they mention after a visit. Example: "after skiing can you find stores so we can make dinner?" means find grocery stores, stop=the ski visit. For find/add, stop is the existing visit to go AFTER if applicable, otherwise 0. Use both sides of recent_conversation to resolve references such as "the second store". For add, search names the chosen place. For help or clarification put a useful short conversational answer in reply, grounded in the schedule. Do not invent venues, hours or availability; use find for venue recommendations. Otherwise reply is empty. Never invent missing values.`
	// The extra rules increased invalid output on the smaller CPU model.
	if a.localQwen35() {
		prompt += `
Output rules:
- No action has run. Only help can have a non-empty reply. Never confirm a change.
- Classify the request first. Places search and the server will determine feasibility. Always give a search phrase for find, add, swap and full_day, including "nearby" requests.
- For a question about one visit, set stop to that visit's number. For a time-only move do not copy the existing duration. Set minutes to 0.
- Requests to remove a visit, change a booking or change several things at once are unsupported. Choose help.
Input: `
	} else {
		prompt += " Input: "
	}
	prompt += string(contextJSON)
	schema := json.RawMessage(`{"type":"object","properties":{"reply":{"type":"string"},"search":{"type":"string"},"action":{"type":"string","enum":["find","plan","add","swap","full_day","schedule","edit","help"]},"stop":{"type":"integer","minimum":0,"maximum":20},"start":{"type":"string"},"minutes":{"type":"integer","minimum":0,"maximum":1440}},"required":["reply","search","action","stop","start","minutes"],"additionalProperties":false}`)
	raw, err := a.generateText(r.Context(), prompt, schema)
	if err != nil {
		return err
	}
	var out assistantIntent
	if json.Unmarshal([]byte(raw), &out) != nil || out.Stop < 0 || out.Stop > len(day.Activities) {
		return domain.Invalid("Please name one stop or ask to see the schedule.")
	}
	anchor := ""
	if out.Stop > 0 {
		anchor, _ = schedule[out.Stop-1]["end"].(string)
	}
	if out.Action == "find" {
		if strings.TrimSpace(out.Search) == "" || len(out.Search) > 200 {
			return domain.Invalid("What kind of place should I look for?")
		}
		if err = a.providerBudget(r, 1); err != nil {
			return err
		}
		matches, e := a.Places.Search(r.Context(), out.Search, trip.Destination)
		if e != nil {
			return e
		}
		var lines []string
		if anchor != "" {
			lines = append(lines, fmt.Sprintf("%s ends at %s local time.", in.Names[out.Stop-1], anchor))
		}
		if len(matches) == 0 {
			lines = append(lines, "I couldn’t find a match in "+trip.Destination+". Is there another neighborhood or type of store you’d like to try?")
		} else {
			lines = append(lines, "Here are options in "+trip.Destination+" from Google Maps:")
			for i, p := range matches[:min(len(matches), 3)] {
				lines = append(lines, fmt.Sprintf("%d. %s — %s", i+1, p.Name, p.Address))
			}
			lines = append(lines, "Check opening hours before heading out. Would you like to add one of these stops?")
		}
		write(w, 200, map[string]any{"action": "reply", "reply": strings.Join(lines, "\n")})
		return nil
	}
	if out.Action == "help" && strings.TrimSpace(out.Reply) != "" {
		if claimedWrite.MatchString(out.Reply) {
			out.Reply = "I haven’t changed your itinerary. Which stop would you like to adjust?"
		}
		write(w, 200, map[string]string{"action": "reply", "reply": out.Reply})
		return nil
	}
	if out.Action == "swap" || out.Action == "full_day" {
		if (out.Action == "swap" && !swapCue.MatchString(in.Message)) ||
			(out.Action == "full_day" && !fullDayCue.MatchString(in.Message)) {
			write(w, 200, map[string]string{"action": "reply", "reply": "Which stop would you like to change, and how? I haven’t replaced any visits."})
			return nil
		}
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
		if e = a.checkReservationTime(r, day.ID, t, minutes); e != nil {
			return e
		}
		if out.Action == "swap" {
			if e = checkActivityTime(day, remove[0].ID, t, minutes); e != nil {
				return e
			}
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
		approval, previewErr := a.Store.Preview(r.Context(), trip.ID, *day, store.DayPlan{Visits: []store.PlannedVisit{visit}, Remove: remove})
		if previewErr != nil {
			return previewErr
		}
		write(w, 200, map[string]any{"approval_id": approval, "action": "plan", "day_id": day.ID, "date": day.Date, "start": start, "end": fmt.Sprintf("%02d:%02d", finish/60, finish%60), "visits": []store.PlannedVisit{visit}, "remove": remove})
		return nil
	}
	if out.Action == "add" {
		message := in.Message
		if out.Search != "" {
			message += ". Search specifically for " + out.Search
		}
		if anchor != "" {
			t, _ := time.Parse("15:04", anchor)
			if anchor >= "23:30" {
				return domain.Invalid("There is too little time after this visit. Should we try another day?")
			}
			if explicitPlanWindow.FindStringSubmatch(message) == nil {
				message += ". Look after the scheduled visit, from " + t.Format("3:04pm") + " to 11:59pm."
			}
		}
		return a.buildDay(w, r, trip, message, *day, days, addVisit, in.History)
	}
	if out.Action == "plan" {
		return a.buildDay(w, r, trip, in.Message, *day, days, previewDay, in.History)
	}
	if out.Action == "edit" {
		if !timingCue.MatchString(in.Message) {
			write(w, 200, map[string]string{"action": "reply", "reply": "Which stop should I adjust, and what time or duration would you like?"})
			return nil
		}
		if out.Stop == 0 || out.Minutes < 0 || out.Minutes > 1440 || (out.Start == "" && out.Minutes == 0) {
			return domain.Invalid("Specify a stop and its new start time or duration.")
		}
		return a.previewTiming(w, r, day, out)
	} else if out.Action != "schedule" && out.Action != "help" {
		return domain.Invalid("Please rephrase your request.")
	}
	write(w, 200, assistantIntent{Action: out.Action, Stop: out.Stop})
	return nil
}

func (a *API) previewTiming(w http.ResponseWriter, r *http.Request, day *domain.Day, edit assistantIntent) error {
	target := day.Activities[edit.Stop-1]
	start, minutes := edit.Start, edit.Minutes
	if (start == "" || target.StartTime != nil && *target.StartTime == start) && (minutes == 0 || minutes == target.DurationMinutes) {
		write(w, 200, map[string]string{"action": "reply", "reply": "That matches the current schedule. What new time or duration should I use?"})
		return nil
	}
	if start == "" && target.StartTime != nil {
		start = *target.StartTime
	}
	if minutes == 0 {
		minutes = target.DurationMinutes
	}
	if start != "" {
		t, err := time.Parse("15:04", start)
		if err != nil || len(start) != 5 {
			return domain.Invalid("Please specify a start time such as 14:30.")
		}
		if err = a.checkReservationTime(r, day.ID, t, minutes); err != nil {
			return err
		}
		if err = checkActivityTime(day, target.ID, t, minutes); err != nil {
			return err
		}
	}
	// Never forward unverified completion language from the model.
	edit.Reply, edit.Search = "", ""
	write(w, 200, edit)
	return nil
}

func (a *API) checkReservationTime(r *http.Request, day string, t time.Time, minutes int) error {
	busy, err := a.Store.ReservationBlocks(r.Context(), user(r), day)
	if err != nil {
		return err
	}
	start := t.Hour()*60 + t.Minute()
	if start+minutes > len(busy) {
		return domain.Invalid("Choose a visit that finishes within the selected day.")
	}
	if busy.Overlaps(start, minutes) {
		return domain.Invalid("That time overlaps a booking or its 15-minute travel buffer. Try a different time.")
	}
	return nil
}
