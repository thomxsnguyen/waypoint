package httpapi

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var namedTime = regexp.MustCompile(`(?i)^(?:(?:can|could|would) you |please )?(?:move|push|shift|reschedule|set|change) (?:the )?(.{1,100}?) (?:to|at|until) (\d{1,2}(?::\d{2})?\s*(?:am|pm)?)[.!?]*$`)
var timeQuestion = regexp.MustCompile(`(?i)^(?:what time is|when is|when's|what time does) (?:the )?(.+?)(?: start)?[.!?]*$`)

// Resolve a single persisted title. Missing or duplicate matches require clarification.
func namedRequest(message string, names []string, previous int) (assistantIntent, bool) {
	message = strings.TrimSpace(message)
	match := namedTime.FindStringSubmatch(message)
	if match == nil {
		match = timeQuestion.FindStringSubmatch(message)
	}
	if match == nil {
		return assistantIntent{}, false
	}
	title := strings.ToLower(strings.TrimSpace(match[1]))
	clarify := func(text string) (assistantIntent, bool) { return assistantIntent{Action: "reply", Reply: text}, true }
	stop := 0
	if title == "it" || title == "that" {
		stop = previous
	} else {
		for i, name := range names {
			if strings.EqualFold(strings.TrimSpace(name), title) {
				if stop != 0 {
					return clarify(fmt.Sprintf("Which %s do you mean? Please use the stop number.", title))
				}
				stop = i + 1
			}
		}
	}
	if stop < 1 || stop > len(names) {
		return clarify("Which stop do you mean? Use its exact name or number from this day.")
	}
	if len(match) == 2 {
		return assistantIntent{Action: "schedule", Stop: stop}, true
	}
	clock := strings.ToUpper(strings.ReplaceAll(match[2], " ", ""))
	layout := "15:04"
	if strings.HasSuffix(clock, "M") {
		layout = "3PM"
		if strings.Contains(clock, ":") {
			layout = "3:04PM"
		}
	} else if strings.IndexByte(clock, ':') < 2 {
		// A padded HH:MM is explicit. Apply the same meal convention to
		// shorthand like "7:30" as to "7", retaining the requested minutes.
		rawHour, minutes, hasMinutes := strings.Cut(clock, ":")
		if !hasMinutes {
			minutes = "00"
		}
		hour, _ := strconv.Atoi(rawHour)
		if hour >= 1 && hour <= 12 {
			switch {
			case strings.EqualFold(names[stop-1], "Dinner") && hour >= 4 && hour <= 11:
				hour += 12
			case strings.EqualFold(names[stop-1], "Breakfast") && hour >= 5 && hour <= 11:
			default:
				return clarify("Did you mean " + clock + " AM or PM?")
			}
		}
		clock = fmt.Sprintf("%02d:%s", hour, minutes)
	}
	parsed, err := time.Parse(layout, clock)
	if err != nil {
		return clarify("What time should I use? Try 7 PM or 19:00.")
	}
	return assistantIntent{Action: "edit", Stop: stop, Start: parsed.Format("15:04")}, true
}
