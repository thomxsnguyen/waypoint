package domain

import (
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"
)

const MaxMoneyCents = 99999999999
const MaxOrganizerBytes = 2 << 20

type Expense struct {
	ReservationID string   `json:"reservation_id,omitempty"`
	Travelers     []string `json:"travelers,omitempty"`
	Name          string   `json:"name"`
	Category      string   `json:"category"`
	Cents         int64    `json:"cents"`
}
type BookingDetails struct {
	Passengers    []string        `json:"passengers,omitempty"`
	Segments      []FlightSegment `json:"segments,omitempty"`
	Provider      string          `json:"provider,omitempty"`
	Checkout      string          `json:"checkout,omitempty"`
	ArrivalTime   string          `json:"arrival_time,omitempty"`
	DepartureTime string          `json:"departure_time,omitempty"`
	Address       string          `json:"address,omitempty"`
	Guests        string          `json:"guests,omitempty"`
	Total         string          `json:"total,omitempty"`
	URL           string          `json:"url,omitempty"`
}
type Reservation struct {
	Source     string          `json:"source,omitempty"`
	Status     string          `json:"status,omitempty"`
	Details    *BookingDetails `json:"details,omitempty"`
	ID         string          `json:"id,omitempty"`
	Inferred   bool            `json:"inferred,omitempty"`
	SourceHash string          `json:"source_hash,omitempty"`
	Name       string          `json:"name"`
	Kind       string          `json:"kind"`
	Date       string          `json:"date"`
	Reference  string          `json:"reference"`
}
type PackingItem struct {
	Name   string `json:"name"`
	Packed bool   `json:"packed"`
}
type Organizer struct {
	Revision     int64         `json:"revision"`
	Budget       int64         `json:"budget"`
	Expenses     []Expense     `json:"expenses"`
	Reservations []Reservation `json:"reservations"`
	Packing      []PackingItem `json:"packing"`
	Destinations []string      `json:"destinations"`
}

func (o Organizer) Validate() error {
	label := func(s string) bool { return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= 200 }
	if o.Revision < 0 || o.Budget < 0 || o.Budget > MaxMoneyCents || o.Expenses == nil || o.Reservations == nil || o.Packing == nil || o.Destinations == nil {
		return Invalid("Provide a valid budget and organizer lists.")
	}
	links := map[string]bool{}
	for _, e := range o.Expenses {
		if !validNames(e.Travelers, 80, true) {
			return Invalid("Use up to 50 distinct traveler names.")
		}
		if e.ReservationID != "" {
			if links[e.ReservationID] {
				return Invalid("This booking is already recorded as an expense.")
			}
			links[e.ReservationID] = true
		}
		if !label(e.Name) || !label(e.Category) || e.Cents <= 0 || e.Cents > MaxMoneyCents {
			return Invalid("Each expense needs a name, category and positive amount.")
		}
	}
	imports := map[string]bool{}
	for _, r := range o.Reservations {
		delete(links, r.ID)
		if r.Status != "" && r.Status != "cancelled" {
			return Invalid("Check the reservation status.")
		}
		if r.Source != "" && (r.SourceHash == "" || r.Source != "paste" && r.Source != "file") {
			return Invalid("Check the reservation source.")
		}
		if r.SourceHash != "" {
			if len(r.SourceHash) != 64 || imports[r.SourceHash] {
				return Invalid("Check for duplicate booking imports.")
			}
			imports[r.SourceHash] = true
		}
		_, err := time.Parse(time.DateOnly, r.Date)
		missingImportDate := r.SourceHash != "" && r.Date == ""
		if (err != nil && !missingImportDate) || !label(r.Name) || utf8.RuneCountInString(r.Reference) > 200 {
			return Invalid("Check the reservation name, type, date and reference.")
		}
		if d := r.Details; d != nil {
			if !validNames(d.Passengers, 120, false) || len(d.Passengers) > 0 && r.Kind != "Flight" {
				return Invalid("Check the flight passengers.")
			}
			if len(d.Segments) > 24 || (len(d.Segments) > 0 && r.Kind != "Flight") {
				return Invalid("Only flight bookings can have segments, up to 24 per booking.")
			}
			for _, segment := range d.Segments {
				if err := segment.validate(); err != nil {
					return err
				}
			}
			if d.Provider != "" && !label(d.Provider) {
				return Invalid("Check the booking provider name.")
			}
			if len(d.URL) > 2048 || len(d.Address) > 720 || len(d.ArrivalTime) > 32 || len(d.DepartureTime) > 32 || len(d.Guests) > 8 || len(d.Total) > 80 {
				return Invalid("Check the booking details.")
			}
			if d.Checkout != "" {
				if _, err := time.Parse(time.DateOnly, d.Checkout); err != nil || d.Checkout <= r.Date {
					return Invalid("Check the departure date.")
				}
			}
		}
		switch r.Kind {
		case "Flight", "Hotel", "Activity", "Airbnb", "Car rental", "Restaurant", "Other":
		default:
			return Invalid("Check the reservation name, type, date and reference.")
		}
	}
	if len(links) > 0 {
		return Invalid("Link each expense to a booking in this trip.")
	}
	for _, p := range o.Packing {
		if !label(p.Name) {
			return Invalid("Enter a packing item name.")
		}
	}
	seen := map[string]bool{}
	for _, d := range o.Destinations {
		k := strings.ToLower(strings.TrimSpace(d))
		if !label(d) || seen[k] {
			return Invalid("Enter distinct destination names.")
		}
		seen[k] = true
	}
	// The client sends the entire document back on every change. Count
	// generated IDs, omitted fields and space for the next revision too.
	body, err := json.Marshal(o)
	if err != nil || len(body)+20 > MaxOrganizerBytes {
		return Invalid("This organizer exceeds 2 MiB. Save fewer items or shorten the details.")
	}
	return nil
}
