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
