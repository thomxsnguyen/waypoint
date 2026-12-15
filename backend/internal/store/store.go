package store

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"time"
	"waypoint/internal/domain"
)

type Store struct{ Pool *pgxpool.Pool }

func mapped(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.NotFound()
	}
	return err
}
func validID(id string) error {
	if _, err := uuid.Parse(id); err != nil {
		return domain.NotFound()
	}
	return nil
}
func (s *Store) User(ctx context.Context, subject string) (string, error) {
	var id string
	err := s.Pool.QueryRow(ctx, `SELECT id FROM users WHERE auth_provider_id=$1`, subject).Scan(&id)
	if !errors.Is(err, pgx.ErrNoRows) {
		return id, err
	}
	// Concurrent first requests converge on the same provider identity.
	err = s.Pool.QueryRow(ctx, `INSERT INTO users(auth_provider_id) VALUES($1) ON CONFLICT(auth_provider_id) DO UPDATE SET auth_provider_id=EXCLUDED.auth_provider_id RETURNING id`, subject).Scan(&id)
	return id, err
}

const tripCols = `id::text,name,destination,start_date::text,end_date::text,timezone,description,
	'owner',EXISTS (SELECT FROM trip_members m WHERE m.trip_id=trips.id),live_revision,places_revision`

// A trip description can include private answers from the planning assistant.
// Use the same projection for both the trip list and direct member links.
const visibleTripCols = `t.id::text,t.name,t.destination,t.start_date::text,t.end_date::text,t.timezone,
	CASE WHEN t.user_id=$1 THEN t.description ELSE '' END AS description,
	CASE WHEN t.user_id=$1 THEN 'owner' ELSE m.role END AS role,
	EXISTS (SELECT FROM trip_members member WHERE member.trip_id=t.id) AS shared,t.live_revision,t.places_revision`
const visibleTrips = ` FROM trips t LEFT JOIN trip_members m ON m.trip_id=t.id AND m.user_id=$1
	WHERE (t.user_id=$1 OR m.user_id IS NOT NULL)`

func scanTrip(row pgx.Row) (domain.Trip, error) {
	t, err := readTrip(row)
	return t, mapped(err)
}

func readTrip(row pgx.Row, extra ...any) (domain.Trip, error) {
	var t domain.Trip
	fields := []any{&t.ID, &t.Name, &t.Destination, &t.StartDate, &t.EndDate, &t.Timezone, &t.Description, &t.Role, &t.Shared, &t.LiveRevision, &t.PlacesRevision}
	err := row.Scan(append(fields, extra...)...)
	return t, err
}

type TripSummary struct {
	domain.Trip
	PlannedDays int `json:"planned_days"`
}

func (s *Store) Trips(ctx context.Context, user string, offset int, query, status string) ([]TripSummary, error) {
	rows, err := s.Pool.Query(ctx, `SELECT id,name,destination,start_date,end_date,timezone,description,role,shared,live_revision,places_revision,planned_days FROM (
        SELECT `+visibleTripCols+`, (SELECT count(*) FROM itinerary_days d WHERE d.trip_id=t.id AND EXISTS (SELECT 1 FROM activities a WHERE a.day_id=d.id)) AS planned_days,
        CASE WHEN (now() AT TIME ZONE t.timezone)::date < t.start_date THEN 'Upcoming' WHEN (now() AT TIME ZONE t.timezone)::date > t.end_date THEN 'Past' ELSE 'In progress' END AS status
        `+visibleTrips+` AND ($3='' OR strpos(lower(t.name || ' ' || t.destination),lower($3))>0)
    ) summaries WHERE $4='' OR status=$4 OR ($4='Draft' AND planned_days=0)
    ORDER BY CASE WHEN $4='Past' THEN end_date END DESC,start_date,id LIMIT 50 OFFSET $2`, user, offset, query, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TripSummary{}
	for rows.Next() {
		var t TripSummary
		t.Trip, err = readTrip(rows, &t.PlannedDays)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
func (s *Store) VisibleTrip(ctx context.Context, user, id string) (domain.Trip, error) {
	if err := validID(id); err != nil {
		return domain.Trip{}, err
	}
	return scanTrip(s.Pool.QueryRow(ctx, `SELECT `+visibleTripCols+visibleTrips+` AND t.id=$2`, user, id))
}

// Trip restricts private workflows (organizer, jobs, assistant) to the owner.
func (s *Store) Trip(ctx context.Context, user, id string) (domain.Trip, error) {
	if err := validID(id); err != nil {
		return domain.Trip{}, err
	}
	return scanTrip(s.Pool.QueryRow(ctx, `SELECT `+tripCols+` FROM trips WHERE id=$1 AND user_id=$2`, id, user))
}

// All trip mutations acquire the same parent row lock. This serializes date
// reconciliation, place deletion and activity ordering, including across tabs.
func lockTrip(ctx context.Context, tx pgx.Tx, user, id string) error {
	if err := validID(id); err != nil {
		return err
	}
	var found string
	return mapped(tx.QueryRow(ctx, `SELECT id FROM trips WHERE id=$1 AND user_id=$2 FOR UPDATE`, id, user).Scan(&found))
}

// Membership changes take the same trip lock. Read permissions again in a
// fresh statement after acquiring it in case a removal won the race.
func lockEditableTrip(ctx context.Context, tx pgx.Tx, user, trip string) (shared bool, err error) {
	if err = validID(trip); err != nil {
		return false, err
	}
	var owner bool
	err = tx.QueryRow(ctx, `SELECT t.user_id=$2 FROM trips t WHERE t.id=$1 AND
		(t.user_id=$2 OR EXISTS (SELECT FROM trip_members WHERE trip_id=t.id AND user_id=$2 AND role='editor'))
		FOR UPDATE`, trip, user).Scan(&owner)
	if err != nil {
		return false, mapped(err)
	}
	err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM trip_members WHERE trip_id=$1
		AND ($3 OR (user_id=$2 AND role='editor')))`, trip, user, owner).Scan(&shared)
	if err == nil && !owner && !shared {
		return false, domain.NotFound()
	}
	return shared, err
}

func reconcileDays(ctx context.Context, tx pgx.Tx, id, start, end string) error {
	var busy bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM itinerary_days d JOIN activities a ON a.day_id=d.id WHERE d.trip_id=$1 AND (d.date<$2::date OR d.date>$3::date))`, id, start, end).Scan(&busy)
	if err != nil {
		return err
	}
	if busy {
		return domain.Conflict("Remove activities from excluded days before shortening the trip.")
	}
	if _, err = tx.Exec(ctx, `DELETE FROM itinerary_days WHERE trip_id=$1 AND (date<$2::date OR date>$3::date)`, id, start, end); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO itinerary_days(trip_id,date) SELECT $1,$2::date+n FROM generate_series(0,$3::date-$2::date) AS n ON CONFLICT(trip_id,date) DO NOTHING`, id, start, end)
	return err
}
func (s *Store) CreateTrip(ctx context.Context, user string, in domain.TripInput) (domain.Trip, error) {
	if err := in.Validate(); err != nil {
		return domain.Trip{}, err
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return domain.Trip{}, err
	}
	defer tx.Rollback(ctx)
	// A retried planner submission must resolve to the same trip even if the
	// first response was lost. Include the authenticated user in the derived UUID
	// so clients never control or collide with another account's primary key.
	id := uuid.New()
	if in.RequestID != "" {
		key, err := uuid.Parse(in.RequestID)
		if err != nil || key == uuid.Nil {
			return domain.Trip{}, domain.Invalid("Invalid trip request ID.")
		}
		id = uuid.NewSHA1(key, []byte("waypoint:trip:"+user))
	}
	t, err := readTrip(tx.QueryRow(ctx, `INSERT INTO trips(id,user_id,name,destination,start_date,end_date,timezone,description)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING RETURNING `+tripCols, id, user, in.Name, in.Destination, in.StartDate, in.EndDate, in.Timezone, in.Description))
	if errors.Is(err, pgx.ErrNoRows) && in.RequestID != "" {
		// A concurrent insert has committed. Never rebuild its days or
		// overwrite changes made since the original request.
		existing, lookupErr := scanTrip(tx.QueryRow(ctx, `SELECT `+tripCols+` FROM trips WHERE id=$1 AND user_id=$2`, id, user))
		if lookupErr != nil {
			return existing, lookupErr
		}
		if existing.Name != in.Name || existing.Destination != in.Destination || existing.StartDate != in.StartDate || existing.EndDate != in.EndDate || existing.Timezone != in.Timezone || existing.Description != in.Description {
			return domain.Trip{}, domain.Conflict("This trip has changed. Review it in My trips before continuing.")
		}
		return existing, nil
	}
	if err != nil {
		return t, err
	}
	// Seed only the newly inserted trip. Replays must preserve any later organizer edits.
	if in.BudgetCents > 0 {
		if _, err = tx.Exec(ctx, `UPDATE trips SET organizer=jsonb_set(organizer,'{budget}',to_jsonb($2::bigint)) WHERE id=$1`, t.ID, in.BudgetCents); err != nil {
			return t, err
		}
	}
	if err = reconcileDays(ctx, tx, t.ID, in.StartDate, in.EndDate); err != nil {
		return t, err
	}
	return t, tx.Commit(ctx)
}

type TripPatch struct {
	TripFields
	Original *TripFields `json:"original,omitempty"`
}

type TripFields struct {
	Name        *string `json:"name"`
	Destination *string `json:"destination"`
	StartDate   *string `json:"start_date"`
	EndDate     *string `json:"end_date"`
	Timezone    *string `json:"timezone"`
	Description *string `json:"description"`
}

func (s *Store) UpdateTrip(ctx context.Context, user, id string, p TripPatch) (domain.Trip, error) {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return domain.Trip{}, err
	}
	defer tx.Rollback(ctx)
	if err = lockTrip(ctx, tx, user, id); err != nil {
		return domain.Trip{}, err
	}
	old, err := scanTrip(tx.QueryRow(ctx, `SELECT `+tripCols+` FROM trips WHERE id=$1`, id))
	if err != nil {
		return old, err
	}
	in := domain.TripInput{Name: old.Name, Destination: old.Destination, StartDate: old.StartDate, EndDate: old.EndDate, Timezone: old.Timezone, Description: old.Description}
	var original TripFields
	if p.Original != nil {
		original = *p.Original
	}
	for _, field := range []struct {
		changed, current, expected *string
	}{
		{p.Name, &in.Name, original.Name},
		{p.Destination, &in.Destination, original.Destination},
		{p.StartDate, &in.StartDate, original.StartDate},
		{p.EndDate, &in.EndDate, original.EndDate},
		{p.Timezone, &in.Timezone, original.Timezone},
		{p.Description, &in.Description, original.Description},
	} {
		if field.changed == nil {
			continue
		}
		if p.Original != nil && field.expected == nil {
			return old, domain.Invalid("Missing original value for edited field.")
		}
		if field.expected != nil && *field.current != *field.expected && *field.current != *field.changed {
			return old, domain.Conflict("This field changed in another tab. Refresh the page and review the latest trip before saving.")
		}
		*field.current = *field.changed
	}
	if err = in.Validate(); err != nil {
		return old, err
	}
	if err = reconcileDays(ctx, tx, id, in.StartDate, in.EndDate); err != nil {
		return old, err
	}
	t, err := scanTrip(tx.QueryRow(ctx, `UPDATE trips SET name=$2,destination=$3,start_date=$4,end_date=$5,timezone=$6,description=$7,updated_at=now() WHERE id=$1 RETURNING `+tripCols, id, in.Name, in.Destination, in.StartDate, in.EndDate, in.Timezone, in.Description))
	if err != nil {
		return t, err
	}
	return t, tx.Commit(ctx)
}
func (s *Store) DeleteTrip(ctx context.Context, user, id string) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = lockTrip(ctx, tx, user, id); err != nil {
		return err
	}
	// Delete activities first so the saved-place FK never depends on cascade order.
	if _, err = tx.Exec(ctx, `DELETE FROM activities WHERE trip_id=$1`, id); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM trips WHERE id=$1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (s *Store) Places(ctx context.Context, user, trip string) ([]domain.SavedPlace, error) {
	if _, err := s.VisibleTrip(ctx, user, trip); err != nil {
		return nil, err
	}
	rows, err := s.Pool.Query(ctx, `SELECT p.id::text,p.trip_id::text,p.provider_place_id,p.notes FROM saved_places p
		WHERE p.trip_id=$2 AND EXISTS (SELECT 1`+visibleTrips+` AND t.id=p.trip_id) ORDER BY p.created_at,p.id`, user, trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.SavedPlace{}
	for rows.Next() {
		var p domain.SavedPlace
		if err = rows.Scan(&p.ID, &p.TripID, &p.ProviderPlaceID, &p.Notes); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
func (s *Store) SavePlace(ctx context.Context, user, trip, providerID, notes string) (domain.SavedPlace, error) {
	var p domain.SavedPlace
	if err := domain.ValidatePlaceID(providerID); err != nil {
		return p, err
	}
	if err := domain.ValidateNotes(notes); err != nil {
		return p, err
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer tx.Rollback(ctx)
	if _, err = lockEditableTrip(ctx, tx, user, trip); err != nil {
		return p, err
	}
	p, err = savePlaceLocked(ctx, tx, trip, providerID, notes)
	if err != nil {
		return p, err
	}
	return p, tx.Commit(ctx)
}

// Callers hold the trip lock so saving and scheduling can commit together.
func savePlaceLocked(ctx context.Context, tx pgx.Tx, trip, providerID, notes string) (domain.SavedPlace, error) {
	var p domain.SavedPlace
	err := tx.QueryRow(ctx, `SELECT id::text,trip_id::text,provider_place_id,notes FROM saved_places WHERE trip_id=$1 AND provider_place_id=$2`, trip, providerID).Scan(&p.ID, &p.TripID, &p.ProviderPlaceID, &p.Notes)
	if err == nil {
		return p, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return p, err
	}
	var count int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM saved_places WHERE trip_id=$1`, trip).Scan(&count); err != nil {
		return p, err
	}
	if count >= 100 {
		return p, domain.Conflict("A trip can contain at most 100 saved places.")
	}
	err = tx.QueryRow(ctx, `INSERT INTO saved_places(trip_id,provider_place_id,notes) VALUES($1,$2,$3) RETURNING id::text,trip_id::text,provider_place_id,notes`, trip, providerID, notes).Scan(&p.ID, &p.TripID, &p.ProviderPlaceID, &p.Notes)
	if err != nil {
		return p, err
	}
	return p, nil
}
func (s *Store) ChangePlace(ctx context.Context, user, trip, id string, notes *string) error {
	if err := validID(id); err != nil {
		return err
	}
	if notes != nil {
		if err := domain.ValidateNotes(*notes); err != nil {
			return err
		}
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = lockTrip(ctx, tx, user, trip); err != nil {
		return err
	}
	var found string
	if err = tx.QueryRow(ctx, `SELECT id FROM saved_places WHERE id=$1 AND trip_id=$2`, id, trip).Scan(&found); err != nil {
		return mapped(err)
	}
	if notes == nil {
		_, err = tx.Exec(ctx, `WITH removed AS (
			DELETE FROM activities WHERE trip_id=$1 AND saved_place_id=$2 RETURNING day_id
		), remaining AS (
			SELECT id, row_number() OVER (PARTITION BY day_id ORDER BY position) - 1 AS pos
			FROM activities
			WHERE day_id IN (SELECT day_id FROM removed) AND saved_place_id IS DISTINCT FROM $2
		)
		UPDATE activities a SET position=r.pos
		FROM remaining r WHERE a.id=r.id AND a.position<>r.pos`, trip, id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `DELETE FROM saved_places WHERE id=$1`, id)
	} else {
		_, err = tx.Exec(ctx, `UPDATE saved_places SET notes=$2 WHERE id=$1`, id, *notes)
	}
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (s *Store) Days(ctx context.Context, user, trip string) ([]domain.Day, error) {
	if _, err := s.Trip(ctx, user, trip); err != nil {
		return nil, err
	}
	return s.days(ctx, user, trip)
}
func (s *Store) VisibleDays(ctx context.Context, user, trip string) ([]domain.Day, error) {
	if _, err := s.VisibleTrip(ctx, user, trip); err != nil {
		return nil, err
	}
	return s.days(ctx, user, trip)
}
func (s *Store) days(ctx context.Context, user, trip string) ([]domain.Day, error) {
	rows, err := s.Pool.Query(ctx, `SELECT d.id::text,d.date::text,d.revision,
		COALESCE((SELECT jsonb_agg(jsonb_build_object(
			'id',a.id,'day_id',a.day_id,'name',a.name,'saved_place_id',a.saved_place_id,
			'start_time',to_char(a.start_time,'HH24:MI'),'duration_minutes',a.duration_minutes,
			'notes',a.notes,'position',a.position,'revision',a.revision) ORDER BY a.position)
			FROM activities a WHERE a.day_id=d.id),'[]'::jsonb)
		FROM itinerary_days d WHERE d.trip_id=$2 AND EXISTS (SELECT 1`+visibleTrips+` AND t.id=d.trip_id)
		ORDER BY d.date`, user, trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Day{}
	for rows.Next() {
		var d domain.Day
		var raw []byte
		if err = rows.Scan(&d.ID, &d.Date, &d.Revision, &raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &d.Activities); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

type itineraryOperation int

const (
	planDay itineraryOperation = iota // owner-only AI workflow
	addStop
	changeStop // update or delete one activity
	reorderDay
)

// TrackParent records the trip resolved inside an authorized itinerary write.
// The caller may send a change hint only after the write has committed.
type trackedParent struct{}

func TrackParent(ctx context.Context, id *string) context.Context {
	return context.WithValue(ctx, trackedParent{}, id)
}

func lockParent(ctx context.Context, tx pgx.Tx, user, id string, op itineraryOperation, expected *int64) (trip, day string, err error) {
	if err = validID(id); err != nil {
		return
	}
	if op == changeStop {
		err = tx.QueryRow(ctx, `SELECT trip_id::text FROM activities WHERE id=$1`, id).Scan(&trip)
	} else {
		day = id
		err = tx.QueryRow(ctx, `SELECT trip_id::text FROM itinerary_days WHERE id=$1`, id).Scan(&trip)
	}
	if err != nil {
		err = mapped(err)
		return
	}
	var shared bool
	if op == planDay {
		err = lockTrip(ctx, tx, user, trip)
	} else {
		shared, err = lockEditableTrip(ctx, tx, user, trip)
	}
	if err != nil {
		return
	}
	if id, ok := ctx.Value(trackedParent{}).(*string); ok {
		*id = trip
	}
	// A writer ahead of us could move or delete a stop while we wait.
	// Checking after the lock also prevents stale reorders of the same IDs.
	var current int64
	if op == changeStop {
		err = mapped(tx.QueryRow(ctx, `SELECT day_id::text,revision FROM activities WHERE id=$1 AND trip_id=$2`, id, trip).Scan(&day, &current))
	} else {
		err = mapped(tx.QueryRow(ctx, `SELECT revision FROM itinerary_days WHERE id=$1 AND trip_id=$2`, id, trip).Scan(&current))
	}
	if err == nil && (op == changeStop || op == reorderDay) {
		if (shared && expected == nil) || (expected != nil && *expected != current) {
			if op == changeStop {
				err = domain.Conflict("This stop changed. Review the current schedule and try again.")
			} else {
				err = domain.Conflict("The itinerary changed. Review the latest schedule before saving.")
			}
		}
	}
	return
}

const activityCols = `id::text,day_id::text,name,coalesce(saved_place_id::text,''),to_char(start_time,'HH24:MI'),duration_minutes,notes,position,revision`

func scanActivity(row pgx.Row) (domain.Activity, error) {
	a, err := readActivity(row)
	return a, mapped(err)
}
func readActivity(row pgx.Row) (domain.Activity, error) {
	var a domain.Activity
	err := row.Scan(&a.ID, &a.DayID, &a.Name, &a.SavedPlaceID, &a.StartTime, &a.DurationMinutes, &a.Notes, &a.Position, &a.Revision)
	return a, err
}
func (s *Store) AddActivity(ctx context.Context, user, day string, in domain.ActivityInput) (domain.Activity, error) {
	var a domain.Activity
	if err := in.Validate(); err != nil {
		return a, err
	}
	if in.SavedPlaceID != "" && validID(in.SavedPlaceID) != nil {
		return a, domain.Invalid("Choose a saved place from this trip.")
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return a, err
	}
	defer tx.Rollback(ctx)
	trip, _, err := lockParent(ctx, tx, user, day, addStop, nil)
	if err != nil {
		return a, err
	}
	if in.ProviderPlaceID != "" {
		// Quick add means one visit to this place on the selected day. A repeated
		// click never changes an existing stop. The manual editor allows revisits.
		place, err := savePlaceLocked(ctx, tx, trip, in.ProviderPlaceID, "")
		if err != nil {
			return a, err
		}
		in.SavedPlaceID = place.ID
		a, err = readActivity(tx.QueryRow(ctx, `SELECT `+activityCols+` FROM activities WHERE day_id=$1 AND saved_place_id=$2 ORDER BY position LIMIT 1`, day, place.ID))
		if err == nil {
			return a, tx.Commit(ctx)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return a, err
		}
	} else if in.SavedPlaceID != "" {
		var exists bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM saved_places WHERE id=$1 AND trip_id=$2)`, in.SavedPlaceID, trip).Scan(&exists); err != nil {
			return a, err
		}
		if !exists {
			return a, domain.Invalid("Choose a saved place from this trip.")
		}
	}
	var position int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM activities WHERE day_id=$1`, day).Scan(&position); err != nil {
		return a, err
	}
	if position >= 100 {
		return a, domain.Conflict("A day can contain at most 100 activities.")
	}
	a, err = scanActivity(tx.QueryRow(ctx, `INSERT INTO activities(trip_id,day_id,saved_place_id,start_time,duration_minutes,notes,position,name) VALUES($1,$2,NULLIF($3,'')::uuid,$4,$5,$6,$7,$8) RETURNING `+activityCols, trip, day, in.SavedPlaceID, in.StartTime, in.DurationMinutes, in.Notes, position, in.Name))
	if err != nil {
		return a, err
	}
	return a, tx.Commit(ctx)
}

type ActivityTiming struct {
	Name            *string `json:"name,omitempty"`
	Notes           *string `json:"notes,omitempty"`
	DayID           *string `json:"day_id,omitempty"`
	StartTime       *string `json:"start_time"`
	DurationMinutes int     `json:"duration_minutes"`
}
type ActivityPatch struct {
	Revision            *int64          `json:"revision"`
	RespectReservations bool            `json:"respect_reservations,omitempty"`
	Name                *string         `json:"name,omitempty"`
	DayID               *string         `json:"day_id"`
	Expected            *ActivityTiming `json:"expected,omitempty"`
	StartTime           json.RawMessage `json:"start_time"`
	DurationMinutes     *int            `json:"duration_minutes"`
	Notes               *string         `json:"notes"`
}

func (s *Store) UpdateActivity(ctx context.Context, user, id string, p ActivityPatch) (domain.Activity, error) {
	var a domain.Activity
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return a, err
	}
	defer tx.Rollback(ctx)
	trip, sourceDay, err := lockParent(ctx, tx, user, id, changeStop, p.Revision)
	if err != nil {
		return a, err
	}
	a, err = scanActivity(tx.QueryRow(ctx, `SELECT `+activityCols+` FROM activities WHERE id=$1`, id))
	if err != nil {
		return a, err
	}
	if expected := p.Expected; expected != nil {
		sameStart := a.StartTime == nil && expected.StartTime == nil || a.StartTime != nil && expected.StartTime != nil && *a.StartTime == *expected.StartTime
		if (expected.Name != nil && *expected.Name != a.Name) || !sameStart || expected.DurationMinutes != a.DurationMinutes || (expected.Notes != nil && *expected.Notes != a.Notes) || (expected.DayID != nil && *expected.DayID != a.DayID) {
			return a, domain.Conflict("This stop changed. Review the current schedule and try again.")
		}
	}
	in := domain.ActivityInput{Name: a.Name, SavedPlaceID: a.SavedPlaceID, StartTime: a.StartTime, DurationMinutes: a.DurationMinutes, Notes: a.Notes}
	if p.Name != nil {
		in.Name = *p.Name
	}
	if p.StartTime != nil {
		if err = json.Unmarshal(p.StartTime, &in.StartTime); err != nil {
			return a, domain.Invalid("Start time must be HH:MM or null.")
		}
	}
	if p.DurationMinutes != nil {
		in.DurationMinutes = *p.DurationMinutes
	}
	if p.Notes != nil {
		in.Notes = *p.Notes
	}
	if err = in.Validate(); err != nil {
		return a, err
	}
	if p.DayID != nil && *p.DayID != sourceDay {
		if err := validID(*p.DayID); err != nil {
			return a, err
		}
		var belongs bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM itinerary_days WHERE id=$1 AND trip_id=$2)`, *p.DayID, trip).Scan(&belongs); err != nil {
			return a, err
		}
		if !belongs {
			return a, domain.NotFound()
		}
		var position int
		if err = tx.QueryRow(ctx, `SELECT count(*) FROM activities WHERE day_id=$1`, *p.DayID).Scan(&position); err != nil {
			return a, err
		}
		if position >= 100 {
			return a, domain.Conflict("A day can contain at most 100 activities.")
		}
		if _, err = tx.Exec(ctx, `UPDATE activities SET day_id=$2, position=$3 WHERE id=$1`, id, *p.DayID, position); err != nil {
			return a, err
		}
		if _, err = tx.Exec(ctx, `UPDATE activities SET position=position-1 WHERE day_id=$1 AND position>$2`, sourceDay, a.Position); err != nil {
			return a, err
		}
	}
	if p.RespectReservations && in.StartTime != nil {
		day := sourceDay
		if p.DayID != nil {
			day = *p.DayID
		}
		t, _ := time.Parse("15:04", *in.StartTime)
		start, left := t.Hour()*60+t.Minute(), in.DurationMinutes
		// Another timed stop may have appeared since the assistant's
		// preview. Check again under the trip lock, excluding this visit.
		var overlap bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(
			SELECT 1 FROM activities WHERE day_id=$1 AND id<>$2 AND start_time IS NOT NULL
			AND extract(epoch FROM start_time)/60 < $3::int
			AND extract(epoch FROM start_time)/60 + duration_minutes > $4::int
		)`, day, id, start+left, start).Scan(&overlap)
		if err != nil {
			return a, err
		}
		if overlap {
			return a, domain.Conflict("That time overlaps another stop. Review the current schedule and try again.")
		}
		// An undo can restore an overnight activity. Check both dates for
		// reservations, even when it ends beyond the last trip day.
		for offset := 0; left > 0; offset++ {
			busy, err := reservationBlocks(ctx, tx, user, day, offset)
			if err != nil {
				return a, err
			}
			minutes := min(left, len(busy)-start)
			if busy.Overlaps(start, minutes) {
				return a, domain.Conflict("Choose another time that leaves room for your reservations.")
			}
			start, left = 0, left-minutes
		}
	}
	a, err = scanActivity(tx.QueryRow(ctx, `UPDATE activities SET start_time=$2,duration_minutes=$3,notes=$4,name=$5,updated_at=now() WHERE id=$1 RETURNING `+activityCols, id, in.StartTime, in.DurationMinutes, in.Notes, in.Name))
	if err != nil {
		return a, err
	}
	return a, tx.Commit(ctx)
}
func (s *Store) DeleteActivity(ctx context.Context, user, id string, revision *int64) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	_, day, err := lockParent(ctx, tx, user, id, changeStop, revision)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM activities WHERE id=$1`, id); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE activities a SET position=o.pos FROM (SELECT id,(row_number() OVER(ORDER BY position)-1)::int AS pos FROM activities WHERE day_id=$1) o WHERE a.id=o.id AND a.position<>o.pos`, day)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (s *Store) Reorder(ctx context.Context, user, day string, ids []string, revision *int64) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, _, err = lockParent(ctx, tx, user, day, reorderDay, revision); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT id::text FROM activities WHERE day_id=$1 ORDER BY position`, day)
	if err != nil {
		return err
	}
	current, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	if err = domain.ValidateOrder(current, ids); err != nil {
		return err
	}
	for i, id := range ids {
		if _, err = tx.Exec(ctx, `UPDATE activities SET position=$2,updated_at=now() WHERE id=$1 AND position<>$2`, id, i); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
