package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"waypoint/internal/domain"
)

type Member struct {
	UserID      string `json:"user_id"`
	DisplayName string `json:"display_name"`
	Role        string `json:"role"`
}
type Invitation struct {
	ID        string    `json:"id"`
	Role      string    `json:"role"`
	ExpiresAt time.Time `json:"expires_at"`
	Token     string    `json:"token,omitempty"`
}
type Sharing struct {
	Members []Member     `json:"members"`
	Invites []Invitation `json:"invites"`
}
type Membership struct {
	TripID string `json:"trip_id"`
	Role   string `json:"role"`
}

func (s *Store) Sharing(ctx context.Context, owner, trip string) (Sharing, error) {
	var out Sharing
	if validID(trip) != nil {
		return out, domain.NotFound()
	}
	// Read memberships and pending invitations from the same owner-scoped snapshot.
	err := s.Pool.QueryRow(ctx, `SELECT
  coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',user_id,'display_name',display_name,'role',role)
    ORDER BY display_name,user_id) FROM trip_members WHERE trip_id=t.id),'[]'),
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'role',role,'expires_at',expires_at)
    ORDER BY expires_at) FROM trip_invites WHERE trip_id=t.id AND expires_at>now()),'[]')
  FROM trips t WHERE id=$1 AND user_id=$2`, trip, owner).Scan(&out.Members, &out.Invites)
	return out, mapped(err)
}

func validateRole(role string) error {
	if role != "editor" && role != "viewer" {
		return domain.Invalid("Choose Editor or Viewer.")
	}
	return nil
}

func (s *Store) CreateInvite(ctx context.Context, owner, trip, role string) (Invitation, error) {
	var out Invitation
	if err := validateRole(role); err != nil {
		return out, err
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if err = lockTrip(ctx, tx, owner, trip); err != nil {
		return out, err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM trip_invites WHERE trip_id=$1 AND expires_at<=now()`, trip); err != nil {
		return out, err
	}
	var secret [32]byte
	if _, err = rand.Read(secret[:]); err != nil {
		return out, err
	}
	hash := sha256.Sum256(secret[:])
	out.Token = base64.RawURLEncoding.EncodeToString(secret[:])
	err = tx.QueryRow(ctx, `INSERT INTO trip_invites(trip_id,role,token_hash) VALUES ($1,$2,$3)
 RETURNING id,role,expires_at`, trip, role, hash[:]).Scan(&out.ID, &out.Role, &out.ExpiresAt)
	if err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}

// An invitation is a bearer capability. Only its digest lives in the database.
// Serialize redemption, revocation and permission changes on the trip row.
func (s *Store) AcceptInvite(ctx context.Context, user, token, name string) (Membership, error) {
	var out Membership
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 50 || strings.IndexFunc(name, unicode.IsControl) != -1 {
		return out, domain.Invalid("Enter a name of up to 50 characters.")
	}
	secret, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil || len(secret) != 32 || len(token) != 43 {
		return out, domain.NotFound()
	}
	hash := sha256.Sum256(secret)
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	var owner string
	err = tx.QueryRow(ctx, `SELECT t.id,t.user_id FROM trips t JOIN trip_invites i ON t.id=i.trip_id WHERE i.token_hash=$1 FOR UPDATE OF t`, hash[:]).Scan(&out.TripID, &owner)
	if err != nil {
		return out, mapped(err)
	}
	if owner == user {
		return out, domain.Conflict("You already own this trip. Share this link with another traveler.")
	}
	err = tx.QueryRow(ctx, `DELETE FROM trip_invites WHERE trip_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp() RETURNING role`, out.TripID, hash[:]).Scan(&out.Role)
	if err != nil {
		return out, mapped(err)
	}
	result, err := tx.Exec(ctx, `INSERT INTO trip_members(trip_id,user_id,display_name,role) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, out.TripID, user, name, out.Role)
	if err != nil {
		return out, err
	}
	if result.RowsAffected() != 1 {
		return out, domain.Conflict("You already have access. Open this trip from My trips.")
	}
	return out, tx.Commit(ctx)
}

func (s *Store) RevokeInvite(ctx context.Context, owner, trip, id string) error {
	if validID(trip) != nil || validID(id) != nil {
		return domain.NotFound()
	}
	var removed string
	err := s.Pool.QueryRow(ctx, `DELETE FROM trip_invites i USING trips t
 WHERE i.trip_id=t.id AND t.id=$1 AND t.user_id=$2 AND i.id=$3 RETURNING i.id`, trip, owner, id).Scan(&removed)
	return mapped(err)
}

// A nil role removes access. Empty or unknown strings never revoke membership.
func (s *Store) ChangeMember(ctx context.Context, owner, trip, user string, role *string) error {
	if validID(user) != nil {
		return domain.NotFound()
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = lockTrip(ctx, tx, owner, trip); err != nil {
		return err
	}
	var changed string
	if role == nil {
		err = tx.QueryRow(ctx, `DELETE FROM trip_members WHERE trip_id=$1 AND user_id=$2 RETURNING user_id`, trip, user).Scan(&changed)
	} else {
		if err = validateRole(*role); err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `UPDATE trip_members SET role=$3 WHERE trip_id=$1 AND user_id=$2 RETURNING user_id`, trip, user, *role).Scan(&changed)
	}
	if err != nil {
		return mapped(err)
	}
	return tx.Commit(ctx)
}
