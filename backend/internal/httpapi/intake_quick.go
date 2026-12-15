package httpapi

import (
	"regexp"
	"strings"
	"time"

	"waypoint/internal/domain"
)

// A skip handles one unanswered field. Defaults handles the remaining
// optional questions in one pass. Never guess a destination or its timezone.
func (in *intakeInput) useDefaults() error {
	b := &in.Brief
	all := in.Action == "defaults"
	if strings.TrimSpace(b.Destination) == "" {
		return domain.Invalid("Choose a destination first.")
	}
	if b.Origin == "" && !b.SkipOrigin {
		b.SkipOrigin = true
		if !all {
			return nil
		}
	}
	hasStart, hasRange := b.resolveDates()
	if !hasStart {
		today, err := time.Parse(time.DateOnly, in.Today)
		if err != nil {
			return domain.Invalid("Please choose a start date.")
		}
		b.Start, b.SuggestedStart = today.AddDate(0, 0, 7).Format(time.DateOnly), true
		if !all {
			return nil
		}
		_, hasRange = b.resolveDates()
	}
	if !hasRange {
		b.End, b.Days = "", 3
		if !all {
			return nil
		}
	}
	if b.Travelers < 1 || b.Travelers > 100 {
		if b.Companion == "" || b.Companion == "Solo" {
			b.Travelers, b.Companion = 1, "Solo"
		} else {
			b.Travelers = 2
		}
	}
	if b.Companion == "" {
		b.SkipCompanion = true
	}
	return nil
}

func departureAlias(city string) string {
	switch strings.ToLower(strings.ReplaceAll(city, ".", "")) {
	case "la":
		return "Los Angeles"
	case "sf":
		return "San Francisco"
	case "nyc":
		return "New York City"
	}
	return ""
}

var (
	monthOnly  = regexp.MustCompile(`(?i)(?:^|\b(?:in|during)\s+)(` + monthName + `)(?:\s+(\d{4}))?(?:[.,!?]|\s+(?:with|for|from|solo|and|on a budget)\b|$)`)
	isoDate    = regexp.MustCompile(`\b\d{4}-\d{2}-\d{2}\b`)
	partnerCue = regexp.MustCompile(`\b(?:partner|girlfriend|boyfriend|wife|husband|spouse|couple)\b`)
	undecided  = regexp.MustCompile(`(?i)\b(?:where should (?:i|we) go|somewhere|anywhere|undecided|surprise me|idk)\b`)
)

// Resolve common explicit choices locally. Keep free-form requests, date
// ranges and corrections with the model when these rules lack enough detail.
func (in intakeInput) quickAnswer() (intakeBrief, bool) {
	b := in.Brief
	message := strings.ToLower(strings.TrimSpace(in.Message))
	opening := b.Destination == "" || strings.HasPrefix(in.Question, destinationQuestion)
	if b.Destination == "" && undecided.MatchString(message) {
		return b, true
	}
	known := opening && b.Destination != "" && b.Timezone != ""
	if known && strings.EqualFold(message, b.Destination) {
		return b, true
	}
	if strings.HasPrefix(in.Question, originQuestion) && (departureAlias(message) != "" || strings.EqualFold(message, b.Origin)) {
		return b, true
	}
	question := strings.ToLower(in.Question)
	if _, number := intakeCount(message); number && (strings.Contains(question, "how many days") || strings.Contains(question, "how many people")) {
		return b, true
	}
	for _, format := range []string{time.DateOnly, "January 2, 2006", "Jan 2, 2006"} {
		if date, err := time.Parse(format, message); err == nil {
			if strings.Contains(question, "how many days") {
				b.End = date.Format(time.DateOnly)
			} else {
				b.Start, b.SuggestedStart = date.Format(time.DateOnly), false
			}
			return b, true
		}
	}
	if message == "tomorrow" || message == "this weekend" || soloAnswer.MatchString(message) || headcountOnly.MatchString(message) || durationCue.FindString(message) == message {
		return b, true
	}
	switch message {
	case "friends":
		b.Companion = "Friends"
		return b, true
	case "family":
		b.Companion = "Family"
		return b, true
	case "partner", "my partner":
		b.Companion = "Partner"
		return b, true
	}
	if !known && !strings.HasPrefix(in.Question, "When would you like your trip to start") {
		return b, false
	}
	if calendarCue.MatchString(message) {
		if len(calendarCue.FindAllString(message, 2)) > 1 {
			return b, false
		}
		if date, err := time.Parse(time.DateOnly, isoDate.FindString(message)); err == nil {
			b.Start, b.SuggestedStart = date.Format(time.DateOnly), false
		} else if start := monthStart(message, in.Today); start != "" {
			b.Start, b.SuggestedStart = start, true
		} else {
			return b, false
		}
	} else if !known {
		return b, false
	}
	if friendGroup.MatchString(message) || partyCount.MatchString(message) {
		// These exact counts are applied alongside all other replies.
		return b, true
	}
	if countCue.MatchString(message) || len(companionCue.FindAllString(message, 2)) > 1 {
		return b, false
	}
	switch cue := companionCue.FindString(message); {
	case partnerCue.MatchString(cue):
		b.Companion = "Partner"
	case cue == "solo" || cue == "alone" || cue == "just me":
		b.Travelers, b.Companion = 1, "Solo"
	case cue != "":
		return b, false
	}
	return b, true
}

// A month, unlike a specific date, is a suggestion the UI must disclose.
// Use the traveler's calendar day rather than server time across zones.
func monthStart(message, reference string) string {
	match := monthOnly.FindStringSubmatch(message)
	today, err := time.Parse(time.DateOnly, reference)
	if match == nil || err != nil {
		return ""
	}
	month, _ := time.Parse("Jan", match[1][:3])
	year := today.Year()
	if match[2] != "" {
		year, _ = intakeCount(match[2])
	} else if month.Month() < today.Month() {
		year++
	}
	if month.Month() == today.Month() && year == today.Year() {
		return reference
	}
	return time.Date(year, month.Month(), 1, 0, 0, 0, 0, time.UTC).Format(time.DateOnly)
}
