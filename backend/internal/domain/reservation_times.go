package domain

import (
	"slices"
	"strings"
	"time"
)

// Use the planner's usual transfer margin. Times are wall-clock minutes in
// the trip's time zone. There is no live routing or airport estimate here.
const TransferMinutes = 15

type DayBlocks [24 * 60]bool

// Reserve also handles a single known time, such as hotel check-in. Offsets
// outside this day allow the transfer margin to carry over midnight.
func (busy *DayBlocks) Reserve(start, end int) {
	for m := max(0, start-TransferMinutes); m < min(len(busy), end+TransferMinutes); m++ {
		busy[m] = true
	}
}

func (busy *DayBlocks) Overlaps(start, minutes int) bool {
	return start < 0 || minutes < 1 || start > len(busy)-minutes ||
		slices.Contains(busy[start:start+minutes], true)
}

// Manual bookings use HH:MM. Existing Gmail stays can also use 3 PM, 3:00pm
// or 3 p.m. Unrecognized or missing values never become midnight bookings.
func bookingMinute(day time.Time, date, clock string) (int, bool) {
	if date == "" || clock == "" {
		return 0, false
	}
	d, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return 0, false
	}
	clock = strings.ToUpper(strings.Join(strings.Fields(clock), ""))
	clock = strings.TrimSuffix(clock, ".")
	clock = strings.ReplaceAll(strings.ReplaceAll(clock, "A.M", "AM"), "P.M", "PM")
	layout := "15:04"
	if strings.HasSuffix(clock, "M") {
		layout = "3:04PM"
		if !strings.Contains(clock, ":") {
			layout = "3PM"
		}
	}
	t, err := time.Parse(layout, clock)
	if err != nil {
		return 0, false
	}
	return int(d.Sub(day)/time.Minute) + t.Hour()*60 + t.Minute(), true
}

func ReservationBlocks(date string, bookings []Reservation) DayBlocks {
	var busy DayBlocks
	day, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return busy
	}
	for _, r := range bookings {
		d := r.Details
		if d == nil {
			continue
		}
		start, end := d.ArrivalTime, d.DepartureTime
		endDate := d.Checkout
		stay := r.Kind == "Hotel" || r.Kind == "Airbnb"
		if !stay && endDate == "" {
			endDate = r.Date
		}
		if r.Kind == "Flight" {
			start, end = d.DepartureTime, d.ArrivalTime
		}
		from, hasStart := bookingMinute(day, r.Date, start)
		to, hasEnd := bookingMinute(day, endDate, end)
		switch {
		case !stay && hasStart && hasEnd && to > from:
			busy.Reserve(from, to)
		case r.Kind == "Flight" && hasStart && !hasEnd && r.Date == date:
			busy.Reserve(from, len(busy))
		case r.Kind == "Flight" && !hasStart && hasEnd && endDate == date:
			busy.Reserve(0, to)
		default:
			// A stay blocks two appointments, never the entire vacation.
			if hasStart {
				busy.Reserve(from, from)
			}
			if hasEnd {
				busy.Reserve(to, to)
			}
		}
	}
	return busy
}
