package store

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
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
