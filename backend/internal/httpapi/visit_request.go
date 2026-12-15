package httpapi

import (
	"regexp"
	"strings"
	"time"

	"waypoint/internal/domain"
)

// A simple addition names the venue type and may anchor it to an existing
// stop. More detailed requests still go through the classifier.
var simpleAddition = regexp.MustCompile(`^(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:add|include|fit in|schedule) (?:(?:a|another|some|more|one) )?(?:local )?(coffee(?: shop| break)?|caf[eé]|restaurants?|museums?)(?: (before|after) (?:the )?(.+))?$`)

func requestedVisit(message string, names []string, day domain.Day) (daySpec, string, bool) {
	message = strings.TrimRight(strings.ToLower(strings.TrimSpace(message)), ".!?")
	match := simpleAddition.FindStringSubmatch(message)
	if match == nil {
		return daySpec{}, "", false
	}
	spec := daySpec{Date: day.Date, Start: "09:00", End: "17:00", Search: strings.TrimSuffix(match[1], "s")}
	if strings.HasPrefix(spec.Search, "coff") || strings.HasPrefix(spec.Search, "caf") {
		spec.Search = "coffee shop"
	}
	if match[2] == "" {
		return spec, "", true
	}

	var anchor *domain.Activity
	for i, name := range names {
		if strings.EqualFold(strings.TrimSpace(name), match[3]) {
			if anchor != nil {
				return spec, "Which stop should I use? More than one has that name.", true
			}
			anchor = &day.Activities[i]
		}
	}
	if anchor == nil || anchor.StartTime == nil {
		return spec, "Which scheduled stop should I use? Please give its name and time.", true
	}
	// Existing activity blocks include travel margins. Bound the search on
	// the requested side even when a later gap would otherwise fit better.
	if match[2] == "before" {
		spec.End = *anchor.StartTime
	} else {
		at, err := time.Parse("15:04", *anchor.StartTime)
		if err != nil || at.Hour()*60+at.Minute()+anchor.DurationMinutes >= 1440 {
			return spec, "There’s no time after that visit today. Which other day works?", true
		}
		spec.Start = at.Add(time.Duration(anchor.DurationMinutes) * time.Minute).Format("15:04")
		spec.End = "23:59"
	}
	if spec.End <= spec.Start {
		return spec, "That stop falls outside the planning window. What time should the day start?", true
	}
	return spec, "", true
}

func matchingVenue(search, primaryType string) bool {
	switch search {
	case "coffee shop":
		return primaryType == "cafe" || primaryType == "coffee_shop"
	case "restaurant":
		return primaryType == "restaurant" || strings.HasSuffix(primaryType, "_restaurant")
	case "museum":
		return primaryType == "museum" || strings.HasSuffix(primaryType, "_museum")
	}
	return true
}
