package httpapi

import (
	"fmt"
	"time"

	"waypoint/internal/domain"
)

// A timing change or swap replaces just one interval. Flexible visits don't
// occupy a slot and an exact handoff between visits is allowed.
func checkActivityTime(day *domain.Day, targetID string, at time.Time, minutes int) error {
	for i, other := range day.Activities {
		if other.ID == targetID || other.StartTime == nil {
			continue
		}
		start, err := time.Parse("15:04", *other.StartTime)
		if err != nil {
			return domain.Invalid("Please review your itinerary. A stop has an invalid start time.")
		}
		if start.Before(at.Add(time.Duration(minutes)*time.Minute)) && at.Before(start.Add(time.Duration(other.DurationMinutes)*time.Minute)) {
			return domain.Invalid(fmt.Sprintf("That time overlaps stop %d at %s. Try a different time.", i+1, *other.StartTime))
		}
	}
	return nil
}
