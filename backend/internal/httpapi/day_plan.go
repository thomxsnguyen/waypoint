package httpapi

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

var explicitPlanWindow = regexp.MustCompile(`(?i)\b((?:1[0-2]|0?[1-9])(?::[0-5][0-9])?\s*(?:am|pm))\s*(?:to|until|through|[-–—])\s*((?:1[0-2]|0?[1-9])(?::[0-5][0-9])?\s*(?:am|pm))\b`)
var planAroundBookings = regexp.MustCompile(`(?i)\b(?:plan|schedule|organize|organise|build) (?:everything |things )?around (?:my |our |the |existing |confirmed )*(?:bookings?|flights?|reservations?|appointments?)\b`)
var beforeFlightRequest = regexp.MustCompile(`(?i)^(?:(?:can|could|would) you )?(?:please )?(?:(?:give|show|suggest|find|plan|add|recommend)(?: me| us)? (?:some )?(?:more |other )?(?:things to do|activities|places to visit|stops|sightseeing)|what (?:else )?(?:can|could|should) (?:i|we) do) (?:before|ahead of) (?:my |our |the )?(?:return |outbound )?flight[.?!]*$`)
var dayPlanRequest = regexp.MustCompile(`(?i)\b(?:plan|build|create|book|schedule|organize|organise)\s+(?:(?:out|me|my|a|an|the|this|full|whole|entire|new|trip|museum|sightseeing)\s+)*(?:day|today|itinerary)\b`)

func planClock(value string) string {
	value = strings.ToUpper(strings.Join(strings.Fields(value), ""))
	layout := "3PM"
	if strings.Contains(value, ":") {
		layout = "3:04PM"
	}
	t, _ := time.Parse(layout, value)
	return t.Format("15:04")
}

func (a *API) applyDayPlan(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Approval string               `json:"approval_id"`
		Key      string               `json:"idempotency_key"`
		Remove   []domain.Activity    `json:"remove"`
		Visits   []store.PlannedVisit `json:"visits"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if err := a.Store.ApplyDayChange(r.Context(), user(r), r.PathValue("day"), in.Visits, in.Remove, in.Approval, in.Key); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

// The landing planner fixes the date and saves each day as a single transaction.
func (a *API) generateLandingDay(w http.ResponseWriter, r *http.Request) error {
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	days, err := a.Store.Days(r.Context(), user(r), trip.ID)
	if err != nil {
		return err
	}
	for i, day := range days {
		if day.ID != r.PathValue("day") {
			continue
		}
		if len(day.Activities) > 0 {
			w.WriteHeader(204)
			return nil
		}
		if a.ModelURL == "" || a.ModelName == "" {
			return domain.Invalid("AI planning is currently offline.")
		}
		if !a.allow(r.Context(), "landing-plan:"+user(r), 1, 60) {
			return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Planning is busy. Retry in a minute to resume your trip."}
		}
		themes := []string{"local highlights and historic landmarks", "neighborhood markets and food", "parks and gardens", "art and architecture", "local culture and museums", "scenic walks", "independent shops and cafes"}
		start, theme := landingDayPreferences(trip.Description, themes[i%len(themes)], i+1)
		message := fmt.Sprintf("Plan day %d of %d in %s on %s, from %s to 5pm. Focus on %s.", i+1, len(days), trip.Destination, day.Date, start, theme)
		return a.buildDay(w, r, trip, message, day, days, saveDay, nil)
	}
	return domain.NotFound()
}

type daySpec struct{ Date, Start, End, Search string }

type planMode int

const (
	previewDay planMode = iota
	saveDay
	addVisit
	beforeFlight
)

func (a *API) buildDay(w http.ResponseWriter, r *http.Request, trip domain.Trip, message string, selected domain.Day, days []domain.Day, mode planMode, history []string) error {
	window := explicitPlanWindow.FindStringSubmatch(message)
	if window != nil && planClock(window[2]) <= planClock(window[1]) {
		return domain.Invalid("The finish must be later on the same day. Did you mean 9am–5pm? Edit your message and send it again.")
	}
	var spec daySpec
	context, _ := json.Marshal(map[string]any{"trip": currentTripContext(trip, selected), "recent_conversation": history, "request": message})
	raw, err := a.generateText(r.Context(), `Extract a single day plan from this request. Date=YYYY-MM-DD of requested trip day, default selected_date. Start and End are 24-hour HH:MM. Keep explicit AM/PM exactly: 9pm is 21:00; 5pm is 17:00. Default window 09:00 to 17:00. Search is a short place-search phrase describing the traveler's preferred sights and area, default "top attractions". Input: `+string(context), json.RawMessage(`{"type":"object","properties":{"Date":{"type":"string"},"Start":{"type":"string"},"End":{"type":"string"},"Search":{"type":"string"}},"required":["Date","Start","End","Search"],"additionalProperties":false}`))
	if err != nil {
		return err
	}
	if json.Unmarshal([]byte(raw), &spec) != nil {
		return domain.Invalid("Please include the day and its start and finish times.")
	}
	if window != nil {
		spec.Start = planClock(window[1])
		spec.End = planClock(window[2])
	}
	if mode != previewDay || spec.Date == "" || planAroundBookings.MatchString(message) {
		spec.Date = selected.Date
	}
	var day *domain.Day
	for i := range days {
		if days[i].Date == spec.Date {
			day = &days[i]
			break
		}
	}
	if day == nil {
		return domain.Invalid("Choose a date within this trip.")
	}
	return a.scheduleDay(w, r, trip, day, days, mode, spec)
}

func (a *API) scheduleDay(w http.ResponseWriter, r *http.Request, trip domain.Trip, day *domain.Day, days []domain.Day, mode planMode, spec daySpec) error {
	schedule, err := a.Store.ReservationSchedule(r.Context(), user(r), day.ID)
	if err != nil {
		return err
	}
	if mode == beforeFlight {
		first, last, known := schedule.BeforeFlight()
		if !known {
			write(w, 200, map[string]string{"action": "reply", "reply": "I couldn’t verify a departure time on this day. Check the flight in Organizer or select the day you fly out."})
			return nil
		}
		if last-first < 30 {
			write(w, 200, map[string]string{"action": "reply", "reply": "There isn’t enough time for a visit after checkout or 9 AM while keeping the airport transfer and check-in time free."})
			return nil
		}
		spec.Start = fmt.Sprintf("%02d:%02d", first/60, first%60)
		spec.End = fmt.Sprintf("%02d:%02d", last/60, last%60)
	}
	start, e1 := time.Parse("15:04", spec.Start)
	end, e2 := time.Parse("15:04", spec.End)
	if e1 != nil || e2 != nil || !end.After(start) {
		return domain.Invalid("The finish must be later on the same day. Did you mean 9am–5pm? Edit your message and send it again.")
	}
	if len(strings.TrimSpace(spec.Search)) < 2 || len(spec.Search) > 200 {
		return domain.Invalid("Describe the places you would like to visit.")
	}
	if err := a.providerBudget(r, 1); err != nil {
		return err
	}
	places, err := a.Places.Search(r.Context(), spec.Search, trip.Destination)
	if err != nil {
		return err
	}
	saved, err := a.Store.Places(r.Context(), user(r), trip.ID)
	if err != nil {
		return err
	}
	providerIDs := map[string]string{}
	for _, p := range saved {
		providerIDs[p.ID] = p.ProviderPlaceID
	}
	used := map[string]bool{}
	visited := map[string]bool{}
	if mode == saveDay {
		for _, other := range days {
			for _, act := range other.Activities {
				visited[providerIDs[act.SavedPlaceID]] = true
			}
		}
	}
	occupied := schedule.Busy
	hasBookings := slices.Contains(occupied[:], true)
	for _, act := range day.Activities {
		used[providerIDs[act.SavedPlaceID]] = true
		if act.StartTime != nil {
			t, e := time.Parse("15:04", *act.StartTime)
			if e != nil {
				continue
			}
			m := 60*t.Hour() + t.Minute()
			occupied.Reserve(m, m+act.DurationMinutes)
		}
	}
	if mode == saveDay {
		// Prefer new venues while allowing revisits when search coverage is sparse.
		slices.SortStableFunc(places, func(l, r domain.Place) int {
			if visited[l.ProviderPlaceID] == visited[r.ProviderPlaceID] {
				return 0
			}
			if visited[l.ProviderPlaceID] {
				return 1
			}
			return -1
		})
	}
	candidates := make([]domain.Place, 0, 8)
	for _, p := range places {
		if mode == saveDay && excludedByPreferences(trip.Description, p) {
			continue
		}
		if mode == addVisit && !matchingVenue(spec.Search, p.PrimaryType) {
			continue
		}
		if p.ProviderPlaceID != "" && !used[p.ProviderPlaceID] {
			candidates = append(candidates, p)
			used[p.ProviderPlaceID] = true
			if len(candidates) == 8 {
				break
			}
		}
	}
	if len(candidates) == 0 {
		if mode == addVisit {
			write(w, 200, map[string]string{"action": "reply", "reply": "I couldn’t verify a new match. Should I search a different neighborhood or type of place?"})
			return nil
		}
		return domain.Invalid("No new places matched. Try another neighborhood or interest.")
	}
	first, last := start.Hour()*60+start.Minute(), end.Hour()*60+end.Minute()
	if mode == addVisit {
		candidates = candidates[:1]
	}
	visits := scheduleVisits(candidates, first, last, occupied[:])
	if len(visits) == 0 {
		// A travel day can be fully booked. Leave it alone so multi-day
		// planning can continue with the next day. An interactive preview
		// still asks the traveler to choose a different window.
		if mode == saveDay && hasBookings {
			write(w, http.StatusOK, map[string]string{"skipped": "reservations"})
			return nil
		}
		if hasBookings {
			return domain.Invalid("There’s too little time around your bookings and stops. Try a wider time window or another day.")
		}
		return domain.Invalid("Your scheduled stops leave too little room. Tell me which stop to replace, or ask to spend the whole day at the new place.")
	}
	if mode == saveDay {
		if err = a.Store.ApplyDayPlan(r.Context(), user(r), day.ID, visits); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	}
	approval, previewErr := a.Store.Preview(r.Context(), trip.ID, *day, store.DayPlan{Visits: visits, BeforeFlight: mode == beforeFlight})
	if previewErr != nil {
		return previewErr
	}
	write(w, 200, map[string]any{"approval_id": approval, "action": "plan", "addition": mode == addVisit, "day_id": day.ID, "date": day.Date, "start": spec.Start, "end": spec.End, "visits": visits})
	return nil
}

func visitMinutes(kind string) int {
	switch kind {
	case "cafe", "coffee_shop", "bakery", "ice_cream_shop", "observation_deck", "scenic_spot":
		return 30
	case "museum", "art_gallery", "botanical_garden", "historical_landmark", "aquarium":
		return 90
	case "national_park", "hiking_area", "zoo", "ski_resort", "amusement_park":
		return 180
	default:
		return 60
	}
}

// Mirror the map's fallback of 30 km/h over the great-circle distance.
// Round up to five minutes and keep the usual margin for nearby stops.
func estimatedTransfer(from, to *domain.Location) int {
	if from == nil || to == nil {
		return domain.TransferMinutes
	}
	const rad = math.Pi / 180
	lat := math.Sin((to.Lat - from.Lat) * rad / 2)
	lng := math.Sin((to.Lng - from.Lng) * rad / 2)
	h := lat*lat + math.Cos(from.Lat*rad)*math.Cos(to.Lat*rad)*lng*lng
	km := 12742 * math.Asin(math.Sqrt(min(1, h)))
	return max(domain.TransferMinutes, 5*int(math.Ceil(km*60/30/5)))
}

func scheduleVisits(places []domain.Place, start, end int, occupied []bool) []store.PlannedVisit {
	var visits []store.PlannedVisit
	var previous *domain.Location
	var lastEnd int
	for start < end && len(places) > 0 {
		if occupied[start] {
			start++
			continue
		}
		until := start
		for until < end && !occupied[until] {
			until++
		}
		// Prefer a full visit. In a short gap allow a shorter stay, in quarter hours.
		choice, arrival, duration := -1, 0, 0
		for i, p := range places {
			at := start
			if previous != nil {
				at = max(at, lastEnd+estimatedTransfer(previous, p.Location))
			}
			available := (until - at) / 15 * 15
			target := visitMinutes(p.PrimaryType)
			if target <= available {
				choice, arrival, duration = i, at, target
				break
			}
			if choice < 0 && available >= max(30, target*3/4) {
				choice, arrival, duration = i, at, available
			}
		}
		if choice < 0 {
			start = until
			continue
		}
		p := places[choice]
		visits = append(visits, store.PlannedVisit{
			ProviderID: p.ProviderPlaceID, Name: p.Name,
			Start: fmt.Sprintf("%02d:%02d", arrival/60, arrival%60), Minutes: duration,
		})
		places = slices.Delete(places, choice, choice+1)
		previous, lastEnd = p.Location, arrival+duration
		start = lastEnd + domain.TransferMinutes
	}
	return visits
}
