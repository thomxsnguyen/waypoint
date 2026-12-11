package httpapi

import (
	"errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"net/http"
	"time"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

type approval struct {
	Owner, Trip, Day, Snapshot string
	Visits                     []store.ApprovedVisit
	Expires                    time.Time
}

func (a *API) optimizationApply(w http.ResponseWriter, r *http.Request) error {
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	var in struct {
		ID string `json:"approval_id"`
	}
	if err = decode(w, r, &in); err != nil {
		return err
	}
	var p approval
	_, parseErr := uuid.Parse(in.ID)
	if parseErr == nil {
		err = a.Store.Pool.QueryRow(r.Context(), "SELECT payload FROM optimization_approvals WHERE id=$1 AND trip_id=$2 AND expires>now()", in.ID, trip.ID).Scan(&p)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	ok := parseErr == nil && err == nil
	if !ok || p.Owner != user(r) || p.Trip != trip.ID || p.Day != r.PathValue("day") {
		return domain.Conflict("Preview is unavailable or expired. Generate a new preview.")
	}
	if err = a.Store.ApplyOptimization(r.Context(), user(r), trip.ID, p.Day, p.Snapshot, p.Visits, in.ID); err != nil {
		return err
	}

	write(w, 200, map[string]bool{"saved": true})
	return nil
}
