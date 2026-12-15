package httpapi

import (
	"regexp"
	"strconv"
	"strings"

	"waypoint/internal/domain"
)

var (
	lateMorning     = regexp.MustCompile(`(?i)\b(?:i|we) (?:want|like|prefer|love) to sleep in\b|\b(?:i|we) prefer late (?:starts|mornings)\b`)
	avoidMuseums    = regexp.MustCompile(`(?i)\b(?:avoid|skip|no|dislike|hate|don['’]t like|do not like|don['’]t want|do not want) (?:any )?museums?\b`)
	museumName      = regexp.MustCompile(`(?i)\bmuseums?\b`)
	vegetarianMeals = regexp.MustCompile(`(?i)\b(?:is|are|am|i['’]m|we['’]re|prefer|need) (?:a )?vegetarians?\b`)
	veganMeals      = regexp.MustCompile(`(?i)\b(?:is|are|am|i['’]m|we['’]re|prefer|need) (?:a )?vegans?\b`)
	lowCostDay      = regexp.MustCompile(`(?i)\bmake day (\d+) cheaper\b`)
	publicTransit   = regexp.MustCompile(`(?i)\bprefer public (?:transit|transport|transportation)\b`)
)

// These are defaults for a new itinerary. Explicit times in an interactive
// edit remain under the traveler's control. A meal query is a preference,
// never a guarantee about ingredients or available menu items.
func landingDayPreferences(description, theme string, dayNumber int) (start, adjustedTheme string) {
	start = "9am"
	if lateMorning.MatchString(description) {
		start = "10am"
	}
	if museumName.MatchString(theme) && avoidMuseums.MatchString(description) {
		theme = "local culture and historic neighborhoods"
	}
	for _, match := range lowCostDay.FindAllStringSubmatch(description, -1) {
		if n, err := strconv.Atoi(match[1]); err == nil && n == dayNumber {
			theme = "free or low-cost " + theme
			break
		}
	}
	if strings.Contains(theme, "food") || strings.Contains(theme, "cafes") {
		switch {
		case veganMeals.MatchString(description):
			theme += " with vegan options"
		case vegetarianMeals.MatchString(description):
			theme += " with vegetarian options"
		}
	}
	if publicTransit.MatchString(description) {
		theme += " near public transit"
	}
	return start, theme
}

func excludedByPreferences(description string, place domain.Place) bool {
	return avoidMuseums.MatchString(description) &&
		(place.PrimaryType == "museum" || museumName.MatchString(place.Name))
}
