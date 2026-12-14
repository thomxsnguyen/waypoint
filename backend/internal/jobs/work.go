// Package jobs executes traveler-requested changes in the transaction that records completion.
package jobs

import (
	"context"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
	"regexp"
	"time"
	"waypoint/internal/domain"
	"waypoint/internal/routing"
	"waypoint/internal/store"
)

type Request struct {
	RequestID string `json:"request_id"`
	Kind      string `json:"kind"`
	Day       string `json:"day,omitempty"`
	MessageID string `json:"message_id,omitempty"`
	Date      string `json:"date,omitempty"`
	Category  string `json:"category,omitempty"`
}

var messageID = regexp.MustCompile("^[0-9a-fA-F]{1,64}$")

func (r Request) Validate() error {
	if _, err := uuid.Parse(r.RequestID); err != nil {
		return domain.Invalid("Provide a UUID request ID.")
	}
	switch r.Kind {
	case "generate":
		return nil
	case "optimize":
		if _, err := uuid.Parse(r.Day); err != nil {
			return domain.Invalid("Choose a day.")
		}
		return nil
	case "gmail":
		if !messageID.MatchString(r.MessageID) {
			return domain.Invalid("Provide a Gmail API message ID.")
		}
		if _, err := time.Parse(time.DateOnly, r.Date); err != nil {
			return domain.Invalid("Choose a reservation date.")
		}
		if r.Category != "Hotel" && r.Category != "Activity" && r.Category != "Flight" {
			return domain.Invalid("Choose a reservation type.")
		}
		return nil
	}
	return domain.Invalid("Unknown job type.")
}

type Work struct {
	Routes  routing.MatrixProvider
	Redis   *redis.Client
	Subject func(context.Context, string, string) (string, error)
}

func (w Work) execute(ctx context.Context, tx pgx.Tx, trip string, r Request) (string, error) {
	var owner, subject string
	err := tx.QueryRow(ctx, "SELECT t.user_id,u.auth_provider_id FROM trips t JOIN users u ON u.id=t.user_id WHERE t.id=$1 FOR UPDATE OF t", trip).Scan(&owner, &subject)
	if err != nil {
		return "", err
	}
	switch r.Kind {
	case "generate":
		return generate(ctx, tx, trip)
	case "gmail":
		return w.importMail(ctx, tx, trip, subject, r)
	case "optimize":
		return w.optimize(ctx, tx, trip, owner, r.Day)
	}
	return "", domain.Invalid("Unknown job type.")
}

// Only fill empty days, and only with places that the traveler hasn't scheduled.
func generate(ctx context.Context, tx pgx.Tx, trip string) (string, error) {
	tag, err := tx.Exec(ctx, `WITH days AS (
 SELECT id,row_number() OVER(ORDER BY date)-1 AS idx FROM itinerary_days d WHERE trip_id=$1 AND NOT EXISTS(SELECT 1 FROM activities WHERE day_id=d.id)
 ), places AS (
 SELECT id,row_number() OVER(ORDER BY created_at,id)-1 AS idx FROM saved_places p WHERE trip_id=$1 AND NOT EXISTS(SELECT 1 FROM activities WHERE saved_place_id=p.id)
 ), totals AS (SELECT count(*) AS n FROM days)
 INSERT INTO activities(trip_id,day_id,saved_place_id,position)
 SELECT $1,d.id,p.id,p.idx/NULLIF(n,0) FROM places p CROSS JOIN totals JOIN days d ON true WHERE d.idx=p.idx%NULLIF(n,0)`, trip)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("Added %d activities from unscheduled saved places to empty days.", tag.RowsAffected()), nil
}
func (w Work) optimize(ctx context.Context, tx pgx.Tx, trip, owner, day string) (string, error) {
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM itinerary_days WHERE trip_id=$1 AND id=$2)", trip, day).Scan(&exists); err != nil {
		return "", err
	}
	if !exists {
		return "", domain.NotFound()
	}
	rows, err := tx.Query(ctx, `SELECT a.id::text,coalesce(p.provider_place_id,''),a.duration_minutes,(extract(hour from start_time)*60+extract(minute from start_time))::integer FROM activities a LEFT JOIN saved_places p ON p.id=a.saved_place_id WHERE a.trip_id=$1 AND day_id=$2 ORDER BY position`, trip, day)
	if err != nil {
		return "", err
	}
	var stops []routing.Stop
	var ids []string
	for rows.Next() {
		var s routing.Stop
		var id string
		if err = rows.Scan(&s.ID, &id, &s.Duration, &s.FixedStart); err != nil {
			rows.Close()
			return "", err
		}
		if id == "" {
			rows.Close()
			return "", domain.Invalid("Walking routes require a place for every activity.")
		}
		stops = append(stops, s)
		ids = append(ids, id)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return "", err
	}
	if len(stops) < 2 {
		return "Fewer than two stops to optimize.", nil
	}
	if len(stops) > 20 {
		return "", domain.Invalid("Optimization supports up to 20 stops.")
	}
	cost := len(ids) * len(ids)
	if w.Redis != nil && (!routing.Allow(ctx, w.Redis, "routes:"+owner, cost, 800) || !routing.Allow(ctx, w.Redis, "routes:global", cost, 4000)) {
		return "", fmt.Errorf("route quota unavailable")
	}
	matrix, err := w.Routes.Matrix(ctx, ids, routing.Walk)
	if err != nil {
		return "", err
	}
	p, err := routing.Propose(ctx, stops, matrix, 540, 1080, routing.Options{})
	if err != nil {
		return "", err
	}
	if len(p.Proposed.Conflicts) > 0 {
		return "", domain.Conflict("No feasible walking schedule between 09:00 and 18:00.")
	}
	for i, v := range p.Proposed.Visits {
		_, err = tx.Exec(ctx, "UPDATE activities SET position=$1,start_time=$2,updated_at=clock_timestamp() WHERE id=$3", i, fmt.Sprintf("%02d:%02d", v.Start/60, v.Start%60), v.ID)
		if err != nil {
			return "", err
		}
	}
	return fmt.Sprintf("Scheduled %d stops, saving %d walking minutes.", len(stops), p.Savings), nil
}
func (w Work) importMail(ctx context.Context, tx pgx.Tx, trip, subject string, r Request) (string, error) {
	tag, err := tx.Exec(ctx, "INSERT INTO imported_messages VALUES($1,$2) ON CONFLICT DO NOTHING", trip, r.MessageID)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() == 0 {
		return "Message already imported.", nil
	}
	name, err := w.Subject(ctx, subject, r.MessageID)
	if err != nil {
		return "", err
	}
	var org domain.Organizer
	if err = tx.QueryRow(ctx, "SELECT organizer,organizer_revision FROM trips WHERE id=$1", trip).Scan(&org, &org.Revision); err != nil {
		return "", err
	}
	store.AssignLegacyBookingIDs(&org, trip)
	org.Reservations = append(org.Reservations, domain.Reservation{ID: uuid.NewString(), Name: name, Kind: r.Category, Date: r.Date})
	if err = org.Validate(); err != nil {
		return "", err
	}
	_, err = tx.Exec(ctx, "UPDATE trips SET organizer=$2,organizer_revision=organizer_revision+1 WHERE id=$1", trip, org)
	return "Added the reservation to the organizer.", err
}
