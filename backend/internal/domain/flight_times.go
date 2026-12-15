package domain

import (
	_ "embed"
	"strings"
	"time"
	_ "time/tzdata" // The minimal API image need not install a zoneinfo database.
)

// These are planning estimates, not airport-specific advice or traffic data.
const (
	AirportTransferMinutes = 60
	AirportCheckInMinutes  = 120
	beforeDeparture        = AirportTransferMinutes + AirportCheckInMinutes
)

//go:embed airport_zones.txt
var airportDirectory string

type airport struct{ zone, city string }

var airports = func() map[string]airport {
	out := make(map[string]airport)
	for line := range strings.SplitSeq(airportDirectory, "\n") {
		if line == "" {
			continue
		}
		code, rest, _ := strings.Cut(line, " ")
		zone, city, _ := strings.Cut(rest, " ")
		out[code] = airport{zone, city}
	}
	return out
}()

// Per calculation, do not cache untrusted time zone names globally.
type tripClock struct {
	day         time.Time
	location    *time.Location
	destination string
	first, last bool
	zones       map[string]*time.Location
}

// An explicit offset resolves the repeated hour when DST ends. Otherwise
// use the widest possible interval. Never normalize a nonexistent spring
// clock or silently substitute the browser's or trip's zone for an airport.
func (c tripClock) instant(code, date, clock, offset string, arrival bool) time.Time {
	if date == "" || clock == "" {
		return time.Time{}
	}
	wall := date + "T" + clock
	const layout = "2006-01-02T15:04"
	if offset != "" {
		t, _ := time.Parse(layout+"Z07:00", wall+offset)
		return t
	}
	zone := airports[code].zone
	if zone == "" {
		return time.Time{}
	}
	loc, ok := c.zones[zone]
	if !ok {
		loc, _ = time.LoadLocation(zone)
		c.zones[zone] = loc
	}
	if loc == nil {
		return time.Time{}
	}
	t, err := time.ParseInLocation(layout, wall, loc)
	if err != nil || t.Format(layout) != wall {
		return time.Time{}
	}
	_, off := t.Zone()
	for _, delta := range []time.Duration{-24 * time.Hour, 24 * time.Hour} {
		_, other := t.Add(delta).Zone()
		if other == off {
			continue
		}
		alt := t.Add(time.Duration(off-other) * time.Second)
		if alt.Format(layout) == wall && (arrival && alt.After(t) || !arrival && alt.Before(t)) {
			return alt
		}
	}
	return t
}

// Work in civil calendar days, not elapsed 24-hour multiples across DST.
func (c tripClock) minute(instant time.Time) int {
	t := instant.In(c.location)
	y, m, d := t.Date()
	midnight := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	return int(midnight.Sub(c.day)/time.Minute) + t.Hour()*60 + t.Minute()
}

func (c tripClock) matches(code string) bool {
	a := airports[code]
	return strings.EqualFold(code, c.destination) || (a.city != "" && a.zone == c.location.String() && strings.EqualFold(a.city, c.destination))
}

type ReservationSchedule struct {
	Busy            DayBlocks
	Flights         DayBlocks
	Incomplete      bool
	checkoutEnd     int
	departureCutoff *int
}

// Only known departures on the selected local date establish a planning
// deadline. An arrival, overnight flight or transfer mask alone cannot do so.
func (s *ReservationSchedule) departure(at, cutoff int) {
	if at >= 0 && at < len(s.Busy) && (s.departureCutoff == nil || cutoff < *s.departureCutoff) {
		s.departureCutoff = &cutoff
	}
}

// BeforeFlight uses the usual 09:00 start, after checkout if applicable.
// Keep the actual booking details private and the airport buffer intact.
func (s *ReservationSchedule) BeforeFlight() (start, end int, known bool) {
	if s.departureCutoff == nil {
		return 0, 0, false
	}
	return max(9*60, s.checkoutEnd), *s.departureCutoff, true
}

func (s *ReservationSchedule) travel(start, end int) {
	for i := max(0, start); i < min(len(s.Busy), end); i++ {
		s.Busy[i] = true
		s.Flights[i] = true
	}
}

func (s *ReservationSchedule) segments(c tripClock, legs []FlightSegment) {
	var previous time.Time
	var via string
	for _, leg := range legs {
		dep := c.instant(leg.Origin, leg.DepartureDate, leg.DepartureTime, leg.DepartureOffset, false)
		arr := c.instant(leg.Destination, leg.ArrivalDate, leg.ArrivalTime, leg.ArrivalOffset, true)
		// A connection on one ticket isn't a free interval for sightseeing.
		if via == leg.Origin && !c.matches(via) && dep.After(previous) && dep.Sub(previous) <= 12*time.Hour {
			s.travel(c.minute(previous), c.minute(dep))
		}
		via, previous = leg.Destination, arr
		var start, end int
		if !dep.IsZero() {
			start = c.minute(dep.Add(-beforeDeparture * time.Minute))
			if !c.matches(leg.Destination) {
				s.departure(c.minute(dep), start)
			}
		}
		if !arr.IsZero() {
			end = c.minute(arr.Add(AirportTransferMinutes * time.Minute))
		}
		if dep.IsZero() || arr.IsZero() || !arr.After(dep) {
			s.Incomplete = true
			if !dep.IsZero() {
				s.travel(start, c.midnight(dep)+1440)
			}
			if !arr.IsZero() {
				s.travel(c.midnight(arr), end)
			}
			continue
		}
		// For a short inbound flight do not plan local sightseeing that morning
		// at the destination before the traveler has arrived. Likewise on exit.
		inbound, outbound := c.matches(leg.Destination), c.matches(leg.Origin)
		if inbound && !outbound {
			start = min(start, c.midnight(arr))
		} else if outbound && !inbound {
			end = max(end, c.midnight(dep)+1440)
		} else {
			start, end = c.tripBoundary(start, end, c.minute(dep), c.minute(arr))
		}
		s.travel(start, end)
	}
}

func (c tripClock) midnight(t time.Time) int {
	local := t.In(c.location)
	return c.minute(t) - local.Hour()*60 - local.Minute()
}

// A trip may name a region instead of the airport's city. With no known
// direction, treat first-day landings as inbound and last-day departures
// as outbound. Use the actual flight date, not the buffer's date.
func (c tripClock) tripBoundary(start, end, departure, arrival int) (int, int) {
	if c.first && arrival >= 0 && arrival < 1440 {
		start = min(start, 0)
	} else if c.last && departure >= 0 && departure < 1440 {
		end = max(end, 1440)
	}
	return start, end
}
