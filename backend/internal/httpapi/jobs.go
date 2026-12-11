package httpapi

import (
	"context"
	"github.com/jackc/pgx/v5"
	"log/slog"
	"net/http"
	"waypoint/internal/domain"
	"waypoint/internal/jobs"
	"waypoint/internal/routing"
)

func (a *API) allow(ctx context.Context, key string, cost, max int) bool {
	if a.Redis != nil {
		return routing.Allow(ctx, a.Redis, key, cost, max)
	}
	return a.limits.allow(key, cost, max)
}
func (a *API) enqueueJob(w http.ResponseWriter, r *http.Request) error {
	if !a.JobsEnabled {
		return &domain.Error{Status: 503, Code: "JOBS_DISABLED", Message: "Background planning is unavailable."}
	}
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	var in jobs.Request
	if err = decode(w, r, &in); err != nil {
		return err
	}
	if err = in.Validate(); err != nil {
		return err
	}
	var id string
	err = a.Store.Pool.QueryRow(r.Context(), `INSERT INTO trip_jobs(trip_id,request_id,kind,input) VALUES($1,$2,$3,$4) ON CONFLICT(trip_id,request_id) DO UPDATE SET request_id=excluded.request_id WHERE trip_jobs.input=excluded.input RETURNING id`, trip.ID, in.RequestID, in.Kind, in).Scan(&id)
	if err == pgx.ErrNoRows {
		return domain.Conflict("This request ID already belongs to a different job.")
	}
	if err != nil {
		return err
	}
	slog.Info("job accepted", "request_id", w.Header().Get("X-Request-ID"), "job_id", id, "kind", in.Kind)
	write(w, 202, map[string]string{"id": id})
	return nil
}
func (a *API) listJobs(w http.ResponseWriter, r *http.Request) error {
	trip, err := a.Store.Trip(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	rows, err := a.Store.Pool.Query(r.Context(), "SELECT id::text,kind,status,detail FROM trip_jobs WHERE trip_id=$1 ORDER BY created_at DESC LIMIT 50", trip.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []map[string]string{}
	for rows.Next() {
		var id, kind, status, detail string
		if err = rows.Scan(&id, &kind, &status, &detail); err != nil {
			return err
		}
		items = append(items, map[string]string{"id": id, "kind": kind, "status": status, "detail": detail})
	}
	if err = rows.Err(); err != nil {
		return err
	}
	write(w, 200, map[string]any{"enabled": a.JobsEnabled, "jobs": items})
	return nil
}
