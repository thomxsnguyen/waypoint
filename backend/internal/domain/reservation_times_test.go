package domain

import "testing"

func TestReservationBlocks(t *testing.T) {
	const date = "2027-04-10"
	stay := Reservation{Kind: "Airbnb", Date: date, Details: &BookingDetails{
		ArrivalTime: "3:00 p.m.", Checkout: "2027-04-12", DepartureTime: "11 AM",
	}}
	leg := Reservation{Kind: "Flight", Date: date, Details: &BookingDetails{
		DepartureTime: "20:00", Checkout: "2027-04-11", ArrivalTime: "08:30",
	}}
	activities := []Reservation{
		stay,
		leg,
		{Kind: "Restaurant", Date: date, Details: &BookingDetails{ArrivalTime: "09:00", DepartureTime: "10:30"}},
		{Kind: "Activity", Date: date, Details: &BookingDetails{ArrivalTime: "noon"}},
		{Kind: "Other", Date: date},
		{Kind: "Hotel", Date: date, Details: &BookingDetails{DepartureTime: "4 PM"}},
	}
	for _, c := range []struct {
		date     string
		from, to int
	}{
		{date, 8*60 + 45, 10*60 + 45},
		{date, 14*60 + 45, 15*60 + 15},
		{date, 17 * 60, 1440},
		{"2027-04-11", 0, 9*60 + 30},
		{"2027-04-12", 10*60 + 45, 11*60 + 15},
	} {
		busy := ScheduleForDay(c.date, Trip{Timezone: "UTC"}, activities).Busy
		if (c.from > 0 && busy[c.from-1]) || (c.to < 1440 && busy[c.to]) {
			t.Errorf("extra blocked time on %s around [%d, %d)", c.date, c.from, c.to)
		}
		for i := c.from; i < c.to; i++ {
			if !busy[i] {
				t.Fatalf("missing block on %s at minute %d", c.date, i)
			}
		}
	}
	first := ScheduleForDay(date, Trip{Timezone: "UTC"}, activities).Busy
	if first.Overlaps(0, 8*60+45) || first.Overlaps(11*60, 180) || first.Overlaps(16*60, 60) {
		t.Fatal("a missing or ambiguous time was treated as a confirmed appointment")
	}
}

func TestSingleReservationTimes(t *testing.T) {
	const date = "2027-04-10"
	for _, c := range []struct {
		kind, start, end string
		from, to         int
	}{
		{"Flight", "10:15", "", 0, 675},
		{"Flight", "", "3pm", 720, 1440},
		{"Restaurant", "7:30 PM", "", 1155, 1185},
		{"Activity", "12 AM", "", 0, 15},
		{"Hotel", "12 p.m.", "", 705, 735},
		{"Hotel", "25:00", "", 0, 0},
	} {
		busy := ScheduleForDay(date, Trip{Timezone: "UTC"}, []Reservation{{Kind: c.kind, Date: date, Details: &BookingDetails{ArrivalTime: c.start, DepartureTime: c.end}}}).Busy
		for i, blocked := range busy {
			if blocked != (i >= c.from && i < c.to) {
				t.Fatalf("booking %+v minute %d blocked=%t", c, i, blocked)
			}
		}
	}
}
