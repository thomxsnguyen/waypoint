package store

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"slices"
	"strings"
	"waypoint/internal/domain"
)

func (s *Store) Organizer(ctx context.Context, owner, id string) (domain.Organizer, error) {
	var o domain.Organizer
	if err := validID(id); err != nil {
		return o, err
	}
	err := s.Pool.QueryRow(ctx, `SELECT organizer, organizer_revision FROM trips WHERE id=$1 AND user_id=$2`, id, owner).Scan(&o, &o.Revision)
	AssignLegacyBookingIDs(&o, id)
	return o, mapped(err)
}

// AssignLegacyBookingIDs preserves existing detail URLs when a writer
// upgrades old entries. Use the revision from before the write.
func AssignLegacyBookingIDs(o *domain.Organizer, id string) {
	for i := range o.Reservations {
		if o.Reservations[i].ID == "" {
			key := fmt.Sprintf("%s/%d/%d", id, o.Revision, i)
			o.Reservations[i].ID = uuid.NewSHA1(uuid.NameSpaceURL, []byte(key)).String()
		}
	}
}

func (s *Store) SaveOrganizer(ctx context.Context, owner, id string, o domain.Organizer) (domain.Organizer, error) {
	if err := validID(id); err != nil {
		return o, err
	}
	seen := map[string]bool{}
	for i := range o.Reservations {
		r := &o.Reservations[i]
		if r.ID == "" {
			r.ID = uuid.NewString()
		}
		parsed, err := uuid.Parse(r.ID)
		if err != nil || parsed.String() != r.ID || seen[r.ID] {
			return o, domain.Invalid("Invalid or duplicate booking ID.")
		}
		seen[r.ID] = true
	}
	if err := o.Validate(); err != nil {
		return o, err
	}
	err := s.Pool.QueryRow(ctx, `UPDATE trips SET organizer=$1, organizer_revision=organizer_revision+1 WHERE id=$2 AND user_id=$3 AND organizer_revision=$4 RETURNING organizer_revision`, o, id, owner, o.Revision).Scan(&o.Revision)
	if errors.Is(err, pgx.ErrNoRows) {
		if _, err = s.Trip(ctx, owner, id); err != nil {
			return o, err
		}
		return o, domain.Conflict("Another tab updated this organizer. Review the latest entries and retry.")
	}
	return o, err
}

// MoveReservation locks both private documents in UUID order. A concurrent
// destination save is either included in this move or rejected as stale.
func (s *Store) MoveReservation(ctx context.Context, owner, from, to, booking string, revision int64) (domain.Organizer, error) {
	var empty domain.Organizer
	for _, id := range []string{from, to, booking} {
		if validID(id) != nil {
			return empty, domain.NotFound()
		}
	}
	if from == to {
		return empty, domain.Invalid("Choose a different trip.")
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT id::text, organizer, organizer_revision FROM trips
 WHERE user_id=$1 AND id IN ($2,$3) ORDER BY id FOR UPDATE`, owner, from, to)
	if err != nil {
		return empty, err
	}
	defer rows.Close()
	docs := map[string]*domain.Organizer{}
	for rows.Next() {
		var id string
		var o domain.Organizer
		if err := rows.Scan(&id, &o, &o.Revision); err != nil {
			return empty, err
		}
		AssignLegacyBookingIDs(&o, id)
		docs[id] = &o
	}
	if err := rows.Err(); err != nil {
		return empty, err
	}
	source, target := docs[from], docs[to]
	if source == nil || target == nil {
		return empty, domain.NotFound()
	}
	if source.Revision != revision {
		return empty, domain.Conflict("The organizer changed. Check the latest bookings before moving.")
	}
	i := slices.IndexFunc(source.Reservations, func(r domain.Reservation) bool { return r.ID == booking })
	if i < 0 {
		return empty, domain.NotFound()
	}
	moved := source.Reservations[i]
	for _, r := range target.Reservations {
		sameRef := strings.TrimSpace(moved.Reference) != "" && strings.EqualFold(strings.TrimSpace(moved.Reference), strings.TrimSpace(r.Reference))
		if r.ID == booking || moved.SourceHash != "" && r.SourceHash == moved.SourceHash || sameRef && r.Kind == moved.Kind && r.Date == moved.Date {
			return empty, domain.Conflict("That booking is already in the other trip.")
		}
	}
	target.Reservations = append(target.Reservations, moved)
	source.Reservations = slices.Delete(source.Reservations, i, i+1)
	// Costs already recorded in the original budget stay there.
	for i, e := range source.Expenses {
		if e.ReservationID == booking {
			source.Expenses[i].ReservationID = ""
		}
	}
	for _, id := range []string{from, to} {
		doc := docs[id]
		if err := doc.Validate(); err != nil {
			return empty, err
		}
		if err := tx.QueryRow(ctx, `UPDATE trips SET organizer=$1, organizer_revision=organizer_revision+1
 WHERE id=$2 AND user_id=$3 RETURNING organizer_revision`, doc, id, owner).Scan(&doc.Revision); err != nil {
			return empty, err
		}
	}
	return *source, tx.Commit(ctx)
}
