package domain

import (
	"strings"
	"testing"
)

func TestBookingImport(t *testing.T) {
	o := Organizer{Expenses: []Expense{}, Packing: []PackingItem{}, Destinations: []string{}}
	for _, kind := range []string{"Flight", "Hotel", "Activity", "Airbnb", "Car rental", "Restaurant", "Other"} {
		r := Reservation{Kind: kind, Name: "Booking", Date: "2027-01-05", SourceHash: strings.Repeat("a", 64)}
		o.Reservations = []Reservation{r}
		if err := o.Validate(); err != nil {
			t.Fatal(kind, err)
		}
		o.Reservations = append(o.Reservations, r)
		if o.Validate() == nil {
			t.Fatal("duplicate message accepted")
		}
	}
}

func TestOptionalImportedBookingDate(t *testing.T) {
	o := Organizer{Expenses: []Expense{}, Packing: []PackingItem{}, Destinations: []string{}, Reservations: []Reservation{{Name: "Juniper", Kind: "Airbnb", SourceHash: strings.Repeat("a", 64)}}}
	if err := o.Validate(); err != nil {
		t.Fatal(err)
	}
	o.Reservations[0].Date = "2027-02-30"
	if o.Validate() == nil {
		t.Fatal("invalid date accepted")
	}
	o.Reservations[0].Date = ""
	o.Reservations[0].SourceHash = ""
	if o.Validate() == nil {
		t.Fatal("manual reservation without date accepted")
	}
}

func TestFlightSegments(t *testing.T) {
	d := &BookingDetails{}
	o := Organizer{
		Expenses: []Expense{}, Packing: []PackingItem{}, Destinations: []string{},
		Reservations: []Reservation{{Name: "Tokyo to Honolulu", Kind: "Flight", Date: "2027-01-05", Details: d}},
	}
	leg := FlightSegment{Origin: "HND", Destination: "HNL"}
	d.Segments = []FlightSegment{
		leg,
		{Origin: "AKL", Destination: "HNL", DepartureDate: "2027-01-05", ArrivalDate: "2027-01-04", DepartureTime: "00:45"},
	}
	if err := o.Validate(); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []FlightSegment{
		{Destination: "HNL"},
		{Origin: "HND", Destination: "hnl"},
		{Origin: "HND", Destination: "HNL", ArrivalDate: "2027-02-29"},
		{Origin: "HND", Destination: "HNL", DepartureTime: "9:15"},
		{Origin: "HND", Destination: "HNL", ArrivalTime: "24:00"},
		{Origin: "HND", Destination: "HNL", Airline: strings.Repeat("旅", 201)},
		{Origin: "HND", Destination: "HNL", FlightNumber: strings.Repeat("X", 17)},
		{Origin: "HND", Destination: "HNL", Cabin: "   "},
		{Origin: "HND", Destination: "HNL", Seat: "4A\n7A"},
	} {
		d.Segments = []FlightSegment{leg, invalid}
		if o.Validate() == nil {
			t.Errorf("invalid segment accepted: %+v", invalid)
		}
	}
	d.Segments = make([]FlightSegment, 25)
	for i := range d.Segments {
		d.Segments[i] = leg
	}
	if o.Validate() == nil {
		t.Fatal("accepted more than 24 segments")
	}
	d.Segments = d.Segments[:24]
	if err := o.Validate(); err != nil {
		t.Fatal(err)
	}
	o.Reservations[0].Kind = "Hotel"
	if o.Validate() == nil {
		t.Fatal("accepted segments on a hotel booking")
	}
}

func TestOptionalBookingProvider(t *testing.T) {
	d := &BookingDetails{}
	o := Organizer{
		Expenses: []Expense{}, Packing: []PackingItem{}, Destinations: []string{},
		Reservations: []Reservation{{Name: "June Lake", Kind: "Hotel", Date: "2026-11-20", Details: d}},
	}
	for _, provider := range []string{"", "Chase Travel", "Relais & Châteaux"} {
		d.Provider = provider
		if err := o.Validate(); err != nil {
			t.Errorf("valid provider %q rejected: %v", provider, err)
		}
	}
	for _, provider := range []string{"  ", strings.Repeat("x", 201)} {
		d.Provider = provider
		if o.Validate() == nil {
			t.Errorf("invalid provider %q accepted", provider)
		}
	}
}

func TestOrganizerUnicodeBoundaries(t *testing.T) {
	name := strings.Repeat("旅", 200)
	o := Organizer{
		Expenses: []Expense{{Name: name, Category: name, Cents: 1}},
		Packing:  []PackingItem{}, Destinations: []string{},
		Reservations: []Reservation{{Name: name, Kind: "Other", Date: "2027-03-12", Reference: name}},
	}
	if err := o.Validate(); err != nil {
		t.Errorf("valid Unicode organizer rejected: %v", err)
	}
	for _, field := range []*string{&o.Expenses[0].Name, &o.Expenses[0].Category, &o.Reservations[0].Name, &o.Reservations[0].Reference} {
		*field += "旅"
		if err := o.Validate(); err == nil {
			t.Error("accepted a 201-character string")
		}
		*field = name
	}
}

func TestLinkedBookingChargesAndPassengers(t *testing.T) {
	makeTrip := func() Organizer {
		return Organizer{Expenses: []Expense{{Name: "Stay", Category: "Lodging", Cents: 9999, Travelers: []string{"A", "B"}, ReservationID: "1"}},
			Packing: []PackingItem{}, Destinations: []string{},
			Reservations: []Reservation{{ID: "1", Name: "Stay", Kind: "Hotel", SourceHash: strings.Repeat("b", 64), Source: "paste"}},
		}
	}
	if err := makeTrip().Validate(); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []func(*Organizer){
		func(o *Organizer) { o.Expenses = append(o.Expenses, o.Expenses[0]) },
		func(o *Organizer) { o.Expenses[0].ReservationID = "other" },
		func(o *Organizer) { o.Expenses[0].Travelers = []string{"Jane", " jane "} },
		func(o *Organizer) { o.Expenses[0].Travelers = []string{"A\nB"} },
		func(o *Organizer) { o.Reservations[0].Status = "unknown" },
		func(o *Organizer) { o.Reservations[0].Source = "other" },
	} {
		o := makeTrip()
		bad(&o)
		if o.Validate() == nil {
			t.Error("accepted invalid organizer")
		}
	}
	leg := FlightSegment{Origin: "HND", Destination: "SFO", DepartureOffset: "+09:00", ArrivalOffset: "-07:00", Passengers: []string{"Noël Smith", "李"}}
	if err := leg.validate(); err != nil {
		t.Fatal(err)
	}
	leg.ArrivalOffset = "+23:61"
	if leg.validate() == nil {
		t.Fatal("invalid offset")
	}
	leg.ArrivalOffset = "Z"
	leg.Passengers = []string{strings.Repeat("x", 121)}
	if leg.validate() == nil {
		t.Fatal("oversize passenger")
	}
}
