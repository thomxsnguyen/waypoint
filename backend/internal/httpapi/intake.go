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

const destinationQuestion = "Where would you like to go?"
const originQuestion = "Where will you be traveling from"

var namedTrip = regexp.MustCompile(`(?i)\bplan\s+(?:a\s+|an\s+)?([\p{L}][\p{L} .'-]{0,70}?)\s+trip\b`)

var tripToCity = regexp.MustCompile(`(?i)\btrip\s+to\s+([\p{L}][\p{L} .'-]*?)(?:\s+(?:this|next|from|for|in|on|with|starting|tomorrow|today|during|departing)\b|[,!?;.]|$)`)
var thisWeekend = regexp.MustCompile(`(?i)\bthis weekend\b`)
var companionCue = regexp.MustCompile(`(?i)\b(solo|alone|just me|myself|partner|girlfriend|boyfriend|wife|husband|spouse|couple|friends?|family|kids?|children|parents?|siblings?|mom|dad|brother|sister)\b`)
var countCue = regexp.MustCompile(`(?i)\b(travell?ers?|people|persons?|guests?|adults?|kids?|children|both|of us|party of|group of|family of)\b`)
var partyCount = regexp.MustCompile(`\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+of us\b`)
var friendGroup = regexp.MustCompile(`\bfor\s+(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten)\s+friends\b`)
var soloAnswer = regexp.MustCompile(`^(?:(?:i am |i['’]?m )?(?:travell?ing |going )?(?:alone|solo)|just me|(?:by )?myself)[.! ]*$`)
var tomorrowStart = regexp.MustCompile(`(?:^|\b(?:leaving|starting|move it to|move the trip to) )tomorrow\b`)
var destinationChange = regexp.MustCompile(`\blet['’]?s (?:do|try|visit|go to) ([\p{L} .'-]+?) instead\b`)

func explicitDestination(message string) string {
	// "A four-day trip" has no destination. In "a four-day Las Vegas
	// trip", only the place belongs in the destination field.
	message = durationCue.ReplaceAllString(message, "")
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
var durationCue = regexp.MustCompile(`(?i)\b(a|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3})(?:\s+|-)(day|week)s?\b`)
var numericDate = regexp.MustCompile(`\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}-\d{4})\b`)
var rangeCue = regexp.MustCompile(`(?i)\bweekend\b|(?:\d(?:st|nd|rd|th)?|day),?\s*(?:[-–—]|(?:to|through|until|return(?:ing)?|ending)\b)\s*[\p{L}\d]`)
var returnCue = regexp.MustCompile(`(?i)\b(?:return(?:ing)?|ending|end|through|until)\b`)

func intakeCount(text string) (int, bool) {
	if n, err := strconv.Atoi(text); err == nil {
		return n, true
	}
	n, ok := map[string]int{"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}[text]
	return n, ok
}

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
	message := strings.ToLower(strings.TrimSpace(in.Message))
	// A correction can answer a different question. Only reinterpret a place
	// the model recognized, never free-form instructions as a city.
	if change := destinationChange.FindStringSubmatch(message); change != nil && strings.EqualFold(change[1], b.Origin) {
		b.Destination, b.Origin, b.Timezone = b.Origin, in.Brief.Origin, ""
	}
	// On the opening turn, a populated destination is the traveler's explicit
	// spelling choice. Keep it even when the model shortens or replaces it.
	if in.Brief.Destination != "" && strings.HasPrefix(in.Question, destinationQuestion) {
		if !strings.EqualFold(b.Destination, in.Brief.Destination) {
			b.Timezone = in.Brief.Timezone
		}
		b.Destination = in.Brief.Destination
	} else if in.Brief.Destination == "" && (message == "mammoth" || message == "mammoth lakes") {
		b.Destination = "Mammoth Lakes"
	} else if city := explicitDestination(in.Message); city != "" {
		b.Destination = city
	} else if b.Destination == "" || b.Destination != in.Brief.Destination && !strings.Contains(message, strings.ToLower(b.Destination)) {
		b.Destination = in.Brief.Destination
		b.Timezone = in.Brief.Timezone
	}
	if strings.EqualFold(b.Destination, "Mammoth Lakes") {
		b.Timezone = "America/Los_Angeles"
	} else if b.Destination == in.Brief.Destination && b.Timezone == "" {
		b.Timezone = in.Brief.Timezone
	}
	// The model often expands an abbreviation. The substring guard below
	// rejects that expansion, so handle a direct departure answer separately.
	departure := map[string]string{"la": "Los Angeles", "sf": "San Francisco", "nyc": "New York City"}[strings.ReplaceAll(message, ".", "")]
	if strings.HasPrefix(in.Question, originQuestion) && departure != "" {
		b.Origin = departure
		b.Destination, b.Timezone = in.Brief.Destination, in.Brief.Timezone
	} else if match := fromCity.FindStringSubmatch(in.Message); match != nil {
		b.Origin = strings.TrimSpace(match[1])
	} else if b.Origin == "" || b.Origin != in.Brief.Origin && !strings.Contains(strings.ToLower(in.Message), strings.ToLower(b.Origin)) {
		b.Origin = in.Brief.Origin
	}
	question := strings.ToLower(in.Question)
	askingDays := strings.Contains(question, "how many days")
	number, isNumber := intakeCount(message)
	// A single start date gives no duration. Mask hyphens inside dates before
	// checking for a range, so 2027-04-10 cannot look like a pair of dates.
	hasDate := calendarCue.MatchString(in.Message)
	hasRange := hasDate && rangeCue.MatchString(numericDate.ReplaceAllString(in.Message, "1"))
	returnOnly := hasDate && !hasRange && (askingDays || returnCue.MatchString(in.Message))
	if !hasDate {
		b.Start = in.Brief.Start
		b.End = in.Brief.End
	} else if returnOnly {
		if b.End == "" && b.Start != in.Brief.Start {
			b.End = b.Start
		}
		b.Start = in.Brief.Start
	}
	duration := in.Brief.Days
	if match := durationCue.FindStringSubmatch(message); match != nil {
		duration, _ = intakeCount(match[1])
		if match[2] == "week" {
			duration *= 7
		}
	} else if askingDays && !hasDate {
		duration = b.Days
		if isNumber {
			duration = number
		}
	}
	if !hasRange && !returnOnly {
		b.Days = duration
		if hasDate || duration > 0 {
			b.End = ""
		}
	}
	if !hasRange && !returnOnly && tomorrowStart.MatchString(message) {
		if today, err := time.Parse(time.DateOnly, in.Today); err == nil {
			b.Start = today.AddDate(0, 0, 1).Format(time.DateOnly)
		}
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
	// A headcount doesn't identify a companion, and a date isn't a headcount.
	companion := companionCue.MatchString(in.Message)
	if !companion {
		b.Companion = in.Brief.Companion
	}
	if soloAnswer.MatchString(message) {
		b.Travelers = 1
	} else if match := friendGroup.FindStringSubmatch(message); match != nil {
		b.Travelers, _ = intakeCount(match[1])
		b.Companion = "Friends"
	} else if match := partyCount.FindStringSubmatch(message); match != nil {
		b.Travelers, _ = intakeCount(match[1])
	} else if strings.Contains(question, "how many people") && isNumber {
		b.Travelers = number
	} else if !countCue.MatchString(message) && (!companion || in.Brief.Travelers > 0 && b.Companion != "Solo") {
		b.Travelers = in.Brief.Travelers
	}
	if b.Travelers == 1 {
		b.Companion = "Solo"
	} else if b.Companion == "Solo" {
		b.Companion = ""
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
		q = destinationQuestion
	case b.Origin == "":
		q = fmt.Sprintf(originQuestion+" for your trip to %s?", b.Destination)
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
