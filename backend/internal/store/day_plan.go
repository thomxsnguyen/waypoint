package store

import (
	"context"
	"reflect"
	"time"

	"github.com/jackc/pgx/v5"
	"waypoint/internal/domain"
)

type PlannedVisit struct {
	ProviderID string `json:"provider_place_id"`
	Name       string `json:"name"`
	Start      string `json:"start"`
	Minutes    int    `json:"minutes"`
}

// Only the time mask leaves the store. In particular, no confirmation codes,
// addresses or other private details are included in prompts or previews.
func (s *Store) ReservationBlocks(ctx context.Context, user, day string) (domain.DayBlocks, error) {
	return reservationBlocks(ctx, s.Pool, user, day, 0)
}

type scheduleReader interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Store) ReservationSchedule(ctx context.Context, user, day string) (domain.ReservationSchedule, error) {
	if err := validID(day); err != nil {
		return domain.ReservationSchedule{}, err
	}
	return reservationSchedule(ctx, s.Pool, user, day, 0)
}

func reservationBlocks(ctx context.Context, q scheduleReader, user, day string, offset int) (domain.DayBlocks, error) {
	schedule, err := reservationSchedule(ctx, q, user, day, offset)
	return schedule.Busy, err
}

func reservationSchedule(ctx context.Context, q scheduleReader, user, day string, offset int) (domain.ReservationSchedule, error) {
	var date string
	var trip domain.Trip
	var bookings []domain.Reservation
	err := q.QueryRow(ctx, `SELECT (d.date + $3::int)::text, t.timezone, t.destination,
 t.start_date::text, t.end_date::text, t.organizer->'reservations'
 FROM itinerary_days d JOIN trips t ON t.id=d.trip_id
 WHERE d.id=$1 AND t.user_id=$2`, day, user, offset).Scan(&date, &trip.Timezone, &trip.Destination, &trip.StartDate, &trip.EndDate, &bookings)
	if err != nil {
		return domain.ReservationSchedule{}, mapped(err)
	}
	return domain.ScheduleForDay(date, trip, bookings), nil
}

// Append the entire proposal under the same trip lock as ordinary activity edits.
func (s *Store) ApplyDayPlan(ctx context.Context, user, day string, visits []PlannedVisit) error {
	return s.ApplyDayChange(ctx, user, day, visits, nil, "", "")
}

type DayPlan struct {
	Visits       []PlannedVisit
	Remove       []domain.Activity
	BeforeFlight bool
}

type proposal struct {
	Day      string
	Revision *int64
	DayPlan
}

func (s *Store) Preview(ctx context.Context, trip string, day domain.Day, plan DayPlan) (string, error) {
	var id string
	err := s.Pool.QueryRow(ctx, `INSERT INTO optimization_approvals(trip_id,expires,payload)
 VALUES($1,now()+interval '30 minutes',$2) RETURNING id`, trip, proposal{Day: day.ID, Revision: &day.Revision, DayPlan: plan}).Scan(&id)
	return id, err
}

func (s *Store) ApplyDayChange(ctx context.Context, user, day string, visits []PlannedVisit, remove []domain.Activity, approval, key string) error {
	if approval != "" || key != "" {
		if validID(approval) != nil || len(key) == 0 || len(key) > 128 {
			return domain.Invalid("Provide an approval and idempotency key.")
		}
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	trip, _, err := lockParent(ctx, tx, user, day, planDay, nil)
	if err != nil {
		return err
	}
	var plan proposal
	if approval != "" {
		var replay bool
		err = tx.QueryRow(ctx, `SELECT payload, coalesce(status='consumed' AND idempotency_key=$3 AND response_status=204,false)
 FROM optimization_approvals WHERE id=$1 AND trip_id=$2 FOR UPDATE`, approval, trip, key).Scan(&plan, &replay)
		if err != nil {
			return mapped(err)
		}
		if plan.Day != day {
			return domain.Invalid("Approval belongs to another day.")
		}
		if replay {
			return nil
		}
		// A changed anchor can invalidate a before/after request without
		// causing an overlap. Older approval payloads lack a day revision.
		if plan.Revision != nil {
			var current int64
			if err = tx.QueryRow(ctx, "SELECT revision FROM itinerary_days WHERE id=$1", day).Scan(&current); err != nil {
				return mapped(err)
			}
			if current != *plan.Revision {
				return domain.Conflict("The itinerary changed. Ask for a fresh preview before saving.")
			}
		}
		result, err := tx.Exec(ctx, `UPDATE optimization_approvals SET status='consumed', consumed_at=clock_timestamp(), idempotency_key=$2,response_status=204
 WHERE id=$1 AND status='pending' AND expires>clock_timestamp()`, approval, key)
		if err != nil {
			return err
		}
		if result.RowsAffected() != 1 {
			return domain.Conflict("Preview expired or already saved.")
		}
		visits, remove = plan.Visits, plan.Remove
	}
	if len(visits) == 0 || len(visits) > 8 {
		return domain.Invalid("A plan needs one to eight stops.")
	}
	// Saving a reservation also writes this trip row. Recheck after obtaining
	// its lock, without invalidating idempotent replays of committed plans.
	schedule, err := reservationSchedule(ctx, tx, user, day, 0)
	if err != nil {
		return err
	}
	for _, expected := range remove {
		actual, err := scanActivity(tx.QueryRow(ctx, "SELECT "+activityCols+" FROM activities WHERE day_id=$1 AND id=$2", day, expected.ID))
		if err != nil || !reflect.DeepEqual(actual, expected) {
			return domain.Conflict("The itinerary changed. Ask for a fresh preview before saving.")
		}
		if _, err = tx.Exec(ctx, "DELETE FROM activities WHERE day_id=$1 AND id=$2", day, expected.ID); err != nil {
			return err
		}
	}
	var count int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM activities WHERE day_id=$1", day).Scan(&count); err != nil {
		return err
	}
	if count+len(visits) > 100 {
		return domain.Conflict("This day is full.")
	}
	for i, v := range visits {
		if err = domain.ValidatePlaceID(v.ProviderID); err != nil {
			return err
		}
		t, e := time.Parse("15:04", v.Start)
		if e != nil || len(v.Start) != 5 || v.Minutes < 1 || v.Minutes+t.Hour()*60+t.Minute() > 1440 {
			return domain.Invalid("Invalid visit time.")
		}
		start := t.Hour()*60 + t.Minute()
		if plan.BeforeFlight {
			first, last, known := schedule.BeforeFlight()
			if !known || start < first || start+v.Minutes > last {
				return domain.Conflict("The time available before your flight changed. Ask for a fresh plan.")
			}
		}
		if schedule.Busy.Overlaps(start, v.Minutes) {
			return domain.Conflict("A reservation now overlaps this visit or its travel time. Ask for a fresh plan.")
		}
		var conflict bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM activities a LEFT JOIN saved_places p ON p.id=a.saved_place_id WHERE a.day_id=$1 AND (p.provider_place_id=$2 OR (a.start_time IS NOT NULL AND extract(epoch from a.start_time)/60 < $3::int+$4::int AND extract(epoch from a.start_time)/60+a.duration_minutes > $3)))`, day, v.ProviderID, t.Hour()*60+t.Minute(), v.Minutes).Scan(&conflict)
		if err != nil {
			return err
		}
		if conflict {
			return domain.Conflict("A stop or time now overlaps your itinerary. Ask for a fresh plan.")
		}
		var id string
		err = tx.QueryRow(ctx, `INSERT INTO saved_places(trip_id,provider_place_id) VALUES($1,$2) ON CONFLICT(trip_id,provider_place_id) DO UPDATE SET provider_place_id=EXCLUDED.provider_place_id RETURNING id`, trip, v.ProviderID).Scan(&id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO activities(trip_id,day_id,saved_place_id,start_time,duration_minutes,position) VALUES($1,$2,$3,$4,$5,$6)`, trip, day, id, v.Start, v.Minutes, count+i)
		if err != nil {
			return err
		}
	}
	var saved int
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM saved_places WHERE trip_id=$1", trip).Scan(&saved); err != nil {
		return err
	}
	if saved > 100 {
		return domain.Conflict("A trip can contain at most 100 saved places.")
	}
	_, err = tx.Exec(ctx, `WITH ordered AS (SELECT id,row_number() OVER(ORDER BY start_time NULLS LAST,position)-1 AS n FROM activities WHERE day_id=$1) UPDATE activities a SET position=o.n FROM ordered o WHERE a.id=o.id AND a.position<>o.n`, day)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
