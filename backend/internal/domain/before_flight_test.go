package domain

import "testing"

func TestDepartureWindow(t *testing.T) {
	const today = "2030-04-12"
	trip := Trip{Destination: "Tokyo", Timezone: "Asia/Tokyo"}
	flight := func(date, clock string) Reservation {
		return Reservation{Kind: "Flight", Date: date, Details: &BookingDetails{DepartureTime: clock}}
	}
	inbound := Reservation{Kind: "Flight", Details: &BookingDetails{Segments: []FlightSegment{{
		Origin: "KIX", Destination: "HND", DepartureDate: today, DepartureTime: "15:00", ArrivalDate: today, ArrivalTime: "17:00",
	}}}}
	cancelled := flight(today, "13:00")
	cancelled.Status = "cancelled"
	for _, tc := range []struct {
		name     string
		bookings []Reservation
		known    bool
		last     int
	}{
		{"cancelled", []Reservation{cancelled}, false, 0},
		{"missing time", []Reservation{flight(today, "")}, false, 0},
		{"inbound only", []Reservation{inbound}, false, 0},
		{"tomorrow with buffer today", []Reservation{flight("2030-04-13", "01:00")}, false, 0},
		{"early departure", []Reservation{flight(today, "09:00")}, true, 6 * 60},
		{"first active departure", []Reservation{cancelled, flight(today, "19:00"), flight(today, "4:30pm")}, true, 13*60 + 30},
	} {
		t.Run(tc.name, func(t *testing.T) {
			schedule := ScheduleForDay(today, trip, tc.bookings)
			start, end, known := schedule.BeforeFlight()
			if known != tc.known || end != tc.last || (known && start != 9*60) {
				t.Fatalf("got window %d-%d, known=%v", start, end, known)
			}
		})
	}
}
