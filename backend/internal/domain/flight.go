package domain

import (
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Each airport's dates and times are local to that airport. A flight crossing
// the date line can arrive on an earlier calendar day than its departure.
type FlightSegment struct {
	Passengers      []string `json:"passengers,omitempty"`
	DepartureOffset string   `json:"departure_offset,omitempty"`
	ArrivalOffset   string   `json:"arrival_offset,omitempty"`
	Origin          string   `json:"origin"`
	Destination     string   `json:"destination"`
	Airline         string   `json:"airline,omitempty"`
	FlightNumber    string   `json:"flight_number,omitempty"`
	DepartureDate   string   `json:"departure_date,omitempty"`
	DepartureTime   string   `json:"departure_time,omitempty"`
	ArrivalDate     string   `json:"arrival_date,omitempty"`
	ArrivalTime     string   `json:"arrival_time,omitempty"`
	Cabin           string   `json:"cabin,omitempty"`
	Seat            string   `json:"seat,omitempty"`
}

var airportCode = regexp.MustCompile(`^[A-Z]{3}$`)

var flightOffset = regexp.MustCompile(`^(Z|[+-]((0[0-9]|1[0-3]):[0-5][0-9]|14:00))$`)

func validNames(names []string, limit int, distinct bool) bool {
	if len(names) > 50 {
		return false
	}
	seen := map[string]bool{}
	for _, name := range names {
		key := strings.ToLower(strings.TrimSpace(name))
		if key == "" || utf8.RuneCountInString(name) > limit || strings.IndexFunc(name, unicode.IsControl) != -1 || (distinct && seen[key]) {
			return false
		}
		seen[key] = true
	}
	return true
}

func (s FlightSegment) validate() error {
	if !validNames(s.Passengers, 120, false) {
		return Invalid("Check the passenger names.")
	}
	for _, offset := range []string{s.DepartureOffset, s.ArrivalOffset} {
		if offset != "" && !flightOffset.MatchString(offset) {
			return Invalid("Check the UTC offset on this flight.")
		}
	}
	if !airportCode.MatchString(s.Origin) || !airportCode.MatchString(s.Destination) {
		return Invalid("Check the three-letter airport codes.")
	}
	for _, date := range []string{s.DepartureDate, s.ArrivalDate} {
		if date != "" {
			if d, err := time.Parse(time.DateOnly, date); err != nil || d.Year() < 1 {
				return Invalid("Flight dates must use YYYY-MM-DD.")
			}
		}
	}
	for _, clock := range []string{s.DepartureTime, s.ArrivalTime} {
		if clock != "" {
			if _, err := time.Parse("15:04", clock); err != nil || len(clock) != 5 {
				return Invalid("Flight times must use HH:MM.")
			}
		}
	}
	optional := func(value string, limit int) bool {
		return value == "" || (strings.TrimSpace(value) != "" && utf8.RuneCountInString(value) <= limit && strings.IndexFunc(value, unicode.IsControl) == -1)
	}
	if !optional(s.Airline, 200) || !optional(s.FlightNumber, 16) || !optional(s.Cabin, 80) || !optional(s.Seat, 32) {
		return Invalid("Check the airline, flight number, cabin and seat.")
	}
	return nil
}
