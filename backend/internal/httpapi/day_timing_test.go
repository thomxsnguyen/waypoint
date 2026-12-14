package httpapi

import (
	"testing"
	"waypoint/internal/domain"
)

func TestDayTiming(t *testing.T) {
	var occupied [1440]bool
	// A reservation and its transfer buffers leave 30 minutes before 9:30.
	for i := 570; i < 645; i++ {
		occupied[i] = true
	}
	visits := scheduleVisits([]domain.Place{
		{PrimaryType: "museum", Name: "Museum"},
		{PrimaryType: "cafe", Name: "Cafe"},
		{PrimaryType: "restaurant", Name: "Lunch"},
	}, 540, 802, occupied[:])
	if len(visits) != 3 || visits[0].Name != "Cafe" || visits[0].Start != "09:00" || visits[0].Minutes != 30 ||
		visits[1].Start != "10:45" || visits[1].Minutes != 90 || visits[2].Start != "12:30" || visits[2].Minutes != 45 {
		t.Fatalf("unexpected visits: %+v", visits)
	}
}
func TestFullDayTiming(t *testing.T) {
	visits := scheduleVisits(make([]domain.Place, 8), 540, 1020, make([]bool, 1440))
	if len(visits) != 6 || visits[5].Start != "15:15" {
		t.Fatal(visits)
	}
	for _, v := range visits {
		if v.Minutes != 60 {
			t.Fatal(v)
		}
	}
}
