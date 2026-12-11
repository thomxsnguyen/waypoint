package httpapi

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"waypoint/internal/domain"
)

type intakeBrief struct {
	Destination string `json:"destination"`
	Origin      string `json:"origin"`
	Start       string `json:"start"`
	End         string `json:"end"`
	Days        int    `json:"days"`
	Travelers   int    `json:"travelers"`
	Companion   string `json:"companion"`
	Timezone    string `json:"timezone"`
}

var namedTrip = regexp.MustCompile(`(?i)\bplan\s+(?:a\s+|an\s+)?([\p{L}][\p{L} .'-]{0,70}?)\s+trip\b`)

var tripToCity = regexp.MustCompile(`(?i)\btrip\s+to\s+([\p{L}][\p{L} .'-]*?)(?:\s+(?:this|next|from|for|in|on|with|starting|tomorrow|today|during|departing)\b|[,!?;.]|$)`)
var thisWeekend = regexp.MustCompile(`(?i)\bthis weekend\b`)
var partyCue = regexp.MustCompile(`(?i)\b(solo|alone|partner|girlfriend|boyfriend|wife|husband|friends?|family|kids|children|travelers?|people|couple|both|group|us)\b`)

func explicitDestination(message string) string {
	for _, pattern := range []*regexp.Regexp{tripToCity, namedTrip} {
		if match := pattern.FindStringSubmatch(message); match != nil {
			city := strings.TrimSpace(match[1])
			switch strings.ToLower(city) {
			case "a", "an", "the", "my", "our":
				continue
			}
			return city
		}
	}
	return ""
}

var fromCity = regexp.MustCompile(`(?i)\bfrom\s+([\p{L}][\p{L} .'-]*?)(?:\s+(?:on|starting|to|for|with|in|next)\b|[,.!?]|$)`)

var calendarCue = regexp.MustCompile(`(?i)\b(?:today|tomorrow|yesterday|weekend|next|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,4}[-/]\d{1,2}|\d{1,2}(?:st|nd|rd|th))\b`)
var durationCue = regexp.MustCompile(`(?i)\b(a|one|two|three|four|five|six|seven|\d{1,3})\s+(day|week)s?\b`)
var endCue = regexp.MustCompile(`(?i)\b(?:through|until|return|ending|end|to\s+\d)\b|\d\s*[-–]\s*\d{1,2}\b`)

func (a *API) intake(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Brief    intakeBrief `json:"brief"`
		Question string      `json:"question"`
		Message  string      `json:"message"`
		Today    string      `json:"today"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	input, _ := json.Marshal(in)
	if len(input) > 5000 || strings.TrimSpace(in.Message) == "" {
		return domain.Invalid("Please send a short description of your trip.")
	}
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !a.allow(r.Context(), "intake:"+ip, 1, 15) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Give me a minute, then try again."}
	}
	if a.ModelURL == "" || a.ModelName == "" {
		return domain.Invalid("The planner is offline. Please try again later.")
	}
	schema := json.RawMessage(`{"type":"object","properties":{"destination":{"type":"string"},"origin":{"type":"string"},"start":{"type":"string"},"end":{"type":"string"},"days":{"type":"integer"},"travelers":{"type":"integer"},"companion":{"type":"string","enum":["","Solo","Partner","Friends","Family"]},"timezone":{"type":"string"}},"required":["destination","origin","start","end","days","travelers","companion","timezone"],"additionalProperties":false}`)
	raw, err := a.generateText(r.Context(), `Update this travel brief using the traveler's latest message in response to question. Preserve existing answers unless corrected. Never guess missing facts. Unknown strings MUST be empty and unknown numbers 0. Origin means DEPARTURE city only. Destination determines IANA timezone. Dates YYYY-MM-DD; today is reference only, never a default start. A week = 7 days. "My partner and I" = 2 travelers, Partner. "Solo" = 1 traveler. Use the destination named by the traveler verbatim. A correction overrides the previous brief, even if the question asked about something else. Input: `+string(input), schema)
	if err != nil {
		return err
	}
	var b intakeBrief
	if json.Unmarshal([]byte(raw), &b) != nil {
		return domain.Invalid("I couldn’t read that answer. Could you rephrase it?")
	}
	if city := explicitDestination(in.Message); city != "" {
		b.Destination = city
	} else if b.Destination != in.Brief.Destination && !strings.Contains(strings.ToLower(in.Message), strings.ToLower(b.Destination)) {
		b.Destination = in.Brief.Destination
		b.Timezone = in.Brief.Timezone
	}
	if strings.EqualFold(b.Destination, "mammoth") || strings.EqualFold(b.Destination, "mammoth lakes") {
		b.Destination = "Mammoth Lakes"
		b.Timezone = "America/Los_Angeles"
	}
	if durationCue.FindString(in.Message) == "" && !calendarCue.MatchString(in.Message) && !strings.Contains(strings.ToLower(in.Question), "how many days") {
		b.Days = in.Brief.Days
	}
	if match := fromCity.FindStringSubmatch(in.Message); match != nil {
		b.Origin = strings.TrimSpace(match[1])
	} else if b.Origin == "" || b.Origin != in.Brief.Origin && !strings.Contains(strings.ToLower(in.Message), strings.ToLower(b.Origin)) {
		b.Origin = in.Brief.Origin
	}
	// Ground calendar dates in the traveler's message; a duration alone has no departure date.
	if !calendarCue.MatchString(in.Message) {
		b.Start = in.Brief.Start
		b.End = in.Brief.End
	}
	duration := in.Brief.Days
	if match := durationCue.FindStringSubmatch(strings.ToLower(in.Message)); match != nil {
		duration, _ = strconv.Atoi(match[1])
		if duration == 0 {
			duration = map[string]int{"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7}[match[1]]
		}
		if match[2] == "week" {
			duration *= 7
		}
	}
	if duration > 0 && !endCue.MatchString(in.Message) {
		b.Days = duration
		b.End = ""
	}
	if thisWeekend.MatchString(in.Message) {
		if today, err := time.Parse(time.DateOnly, in.Today); err == nil {
			offset := 6 - int(today.Weekday())
			if today.Weekday() == time.Sunday {
				offset = -1
			}
			sat := today.AddDate(0, 0, offset)
			b.Start = sat.Format(time.DateOnly)
			b.End = sat.AddDate(0, 0, 1).Format(time.DateOnly)
		}
	}
	if explicitDestination(in.Message) != "" && !partyCue.MatchString(in.Message) && !strings.ContainsAny(in.Message, "0123456789") {
		b.Travelers = in.Brief.Travelers
		b.Companion = in.Brief.Companion
	}
	start, se := time.Parse(time.DateOnly, b.Start)
	end, ee := time.Parse(time.DateOnly, b.End)
	if se == nil && ee != nil && b.Days >= 1 && b.Days <= 366 {
		end = start.AddDate(0, 0, b.Days-1)
		b.End = end.Format(time.DateOnly)
		ee = nil
	}
	_, ze := time.LoadLocation(b.Timezone)
	q := ""
	switch {
	case b.Destination == "":
		q = "Where would you like to go?"
	case b.Origin == "":
		q = fmt.Sprintf("Where will you be traveling from for your trip to %s?", b.Destination)
	case se != nil:
		q = "When would you like your trip to start?"
	case ee != nil || end.Before(start) || end.Sub(start) >= 366*24*time.Hour:
		q = "How many days would you like to stay, or when would you like to return?"
	case b.Travelers < 1 || b.Travelers > 100:
		q = "How many people are coming, including you?"
	case b.Companion == "":
		q = "Who’s coming along — a partner, friends, family, or just you?"
	case b.Timezone == "" || ze != nil:
		q = "Which city or region are you visiting? I need its local time zone."
	}
	if se == nil && ee == nil {
		b.Days = int(end.Sub(start).Hours()/24) + 1
	}
	write(w, 200, map[string]any{"brief": b, "question": q, "ready": q == ""})
	return nil
}
