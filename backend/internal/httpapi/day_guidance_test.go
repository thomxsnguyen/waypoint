package httpapi

import (
	"strings"
	"testing"

	"waypoint/internal/domain"
)

func TestDayGuidance(t *testing.T) {
	days := []domain.Day{{ID: "first"}, {ID: "second"}, {ID: "third"}}
	for _, c := range []struct{ message, expected string }{
		{"Could you delete the lunch stop?", "choose Remove"},
		{"Move the garden visit to the next day.", "Itinerary day"},
		{"Reschedule lunch for tomorrow", "Itinerary day"},
		{"Edit day 2 for me", "select Day 2"},
		{"Day 4 is too busy", "3 days"},
		{"Can I undo the last change?", "Undo timing edit"},
		{"Remove lunch and add a visit to the zoo instead", ""},
		{"Plan day 1", ""},
		{"Move the first stop to 11:30 am", ""},
		{"Find something to do tomorrow", ""},
		{"Can I undo a timing edit after I save?", ""},
	} {
		got := dayGuidance(c.message, "first", days)
		if (c.expected == "" && got != "") || !strings.Contains(got, c.expected) {
			t.Errorf("dayGuidance(%q) = %q, expected %q", c.message, got, c.expected)
		}
	}
}

func TestDayDirectMove(t *testing.T) {
	for _, c := range []struct {
		message string
		stop    int
		start   string
	}{
		{"Move the first stop to 11:30 am", 1, "11:30"},
		{"Reschedule the third visit to 5 pm.", 3, "17:00"},
		{"Can you move the 4th activity to 14:00?", 4, "14:00"},
		{"Move the 2nd stop to 12am", 2, "00:00"},
		{"Move the first stop to tomorrow", 0, ""},
		{"Move the first stop to 11:30 and make it shorter", 0, ""},
		{"Move the first stop to 25:30", 0, ""},
	} {
		got, ok := directMove(c.message)
		if ok != (c.stop > 0) || got.Stop != c.stop || got.Start != c.start || ok && (got.Action != "edit" || got.Minutes != 0) {
			t.Errorf("directMove(%q) = %+v, %v", c.message, got, ok)
		}
	}
}

func TestDayReplacementRequiresIntent(t *testing.T) {
	for _, message := range []string{"actually theres 5 of us now", "move the first stop to 11:30am", "make it more organized"} {
		if swapCue.MatchString(message) || fullDayCue.MatchString(message) {
			t.Errorf("unrelated message accepted as a replacement request: %q", message)
		}
	}
	if !swapCue.MatchString("modify the schedule stop if needed") || !fullDayCue.MatchString("let's spend the whole day at the garden") {
		t.Fatal("explicit replacement and full-day requests must remain available")
	}
}
