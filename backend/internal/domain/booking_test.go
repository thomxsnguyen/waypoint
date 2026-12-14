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
