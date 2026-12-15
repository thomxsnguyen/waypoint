package domain

import (
	"reflect"
	"testing"
	"time"
)

func TestAirportDirectory(t *testing.T) {
	seen := map[string]bool{}
	for code, a := range airports {
		if !airportCode.MatchString(code) || a.zone == "" {
			t.Errorf("invalid airport %q", code)
		}
		if seen[a.zone] {
			continue
		}
		if _, err := time.LoadLocation(a.zone); err != nil {
			t.Errorf("%s: %v", code, err)
		}
		seen[a.zone] = true
	}
}

func TestAirportClocks(t *testing.T) {
	c := tripClock{zones: map[string]*time.Location{}}
	for _, leg := range []struct {
		from, to, dep, arr string
		minutes            int
	}{
		{"LAX", "HND", "2028-01-31T11:00", "2028-02-01T16:30", 750},
		{"HND", "LAX", "2028-02-02T00:15", "2028-02-01T17:00", 585},
		{"LAX", "JFK", "2028-03-11T23:40", "2028-03-12T09:00", 320},
		{"JFK", "LHR", "2027-12-31T20:30", "2028-01-01T08:10", 400},
		{"LHR", "CDG", "2028-02-28T22:55", "2028-02-29T00:55", 60},
		{"SFO", "SIN", "2028-02-28T22:40", "2028-03-01T07:50", 1030},
		{"LAX", "HNL", "2028-11-05T01:30", "2028-11-05T04:20", 350},
		{"HNL", "AKL", "2028-11-05T22:00", "2028-11-07T06:20", 560},
		{"ICN", "SGN", "2028-05-30T19:20", "2028-05-30T22:50", 330},
	} {
		dep := c.instant(leg.from, leg.dep[:10], leg.dep[11:], "", false)
		arr := c.instant(leg.to, leg.arr[:10], leg.arr[11:], "", true)
		if got := arr.Sub(dep); got != time.Duration(leg.minutes)*time.Minute {
			t.Errorf("%+v took %v", leg, got)
		}
	}
	const date = "2028-11-05"
	if !c.instant("LAX", "2028-03-12", "02:30", "", true).IsZero() || !c.instant("XXX", date, "01:30", "", true).IsZero() {
		t.Error("guessed an invalid clock")
	}
	for _, arrival := range []bool{true, false} {
		offset := "-07:00"
		if arrival {
			offset = "-08:00"
		}
		if !c.instant("LAX", date, "01:30", "", arrival).Equal(c.instant("XXX", date, "01:30", offset, !arrival)) {
			t.Error("ambiguous clock handling")
		}
	}
}

func TestFlightSchedule(t *testing.T) {
	const date = "2030-04-10"
	first := FlightSegment{Origin: "SFO", Destination: "LAX", DepartureDate: date, DepartureTime: "07:00", ArrivalDate: date, ArrivalTime: "08:30"}
	second := FlightSegment{Origin: "LAX", Destination: "HND", DepartureDate: date, DepartureTime: "15:00", ArrivalDate: "2030-04-11", ArrivalTime: "18:00"}
	check := func(day, zone, city, status string, legs []FlightSegment, partial bool, want [][2]int) {
		t.Helper()
		got := ScheduleForDay(day, Trip{Timezone: zone, Destination: city}, []Reservation{{Kind: "Flight", Status: status, Details: &BookingDetails{Segments: legs}}})
		if got.Incomplete != partial || got.Busy != got.Flights || !reflect.DeepEqual(got.Busy.Intervals(), want) {
			t.Errorf("%s %s got %v partial=%t", day, city, got.Busy.Intervals(), got.Incomplete)
		}
	}
	check(date, "America/Los_Angeles", "Los Angeles, CA", "", []FlightSegment{first}, false, [][2]int{{0, 570}})
	check(date, "America/Los_Angeles", "San Francisco", "", []FlightSegment{first}, false, [][2]int{{240, 1440}})
	check(date, "America/Los_Angeles", "Tokyo", "", []FlightSegment{first, second}, false, [][2]int{{240, 1440}})
	check("2030-04-11", "Asia/Tokyo", "Tokyo", "", []FlightSegment{first, second}, false, [][2]int{{0, 1140}})
	check(date, "America/Los_Angeles", "Los Angeles", "cancelled", []FlightSegment{first}, false, [][2]int{})
	first.Origin = "XXX"
	check(date, "America/Los_Angeles", "Los Angeles", "", []FlightSegment{first}, true, [][2]int{{0, 570}})
}

func TestShortFlightsAtTripBoundaries(t *testing.T) {
	trip := Trip{Timezone: "America/Los_Angeles", Destination: "Northern California", StartDate: "2030-04-10", EndDate: "2030-04-12"}
	for _, test := range []struct {
		day        string
		start, end int
	}{
		{trip.StartDate, 0, 17 * 60},
		{"2030-04-11", 11 * 60, 17 * 60},
		{trip.EndDate, 11 * 60, 1440},
	} {
		for _, details := range []BookingDetails{
			{DepartureTime: "14:00", ArrivalTime: "16:00"},
			{Segments: []FlightSegment{{DepartureDate: test.day, DepartureTime: "14:00", ArrivalDate: test.day, ArrivalTime: "16:00", Origin: "LAX", Destination: "SFO"}}},
		} {
			schedule := ScheduleForDay(test.day, trip, []Reservation{{Kind: "Flight", Date: test.day, Details: &details}})
			if got := schedule.Flights.Intervals(); !reflect.DeepEqual(got, [][2]int{{test.start, test.end}}) {
				t.Errorf("%+v got %v", test, got)
			}
		}
	}
}
