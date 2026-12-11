package httpapi

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"testing"
	"time"
	"waypoint/internal/domain"
	"waypoint/internal/jobs"
	"waypoint/internal/routing"
	"waypoint/internal/store"
)

func TestWorkerRecoveryAndIsolation(t *testing.T) {
	pool := database(t)
	api := API{Store: &store.Store{Pool: pool}, Auth: testAuth{}, Places: testPlaces{}, JobsEnabled: true}
	a := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, a.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	enqueue := func(fields string) string {
		body := fmt.Sprintf(`{"request_id":%q,%s}`, uuid.NewString(), fields)
		first := decodeData[map[string]string](t, a.call("POST", base+"/jobs", body, 202))
		second := decodeData[map[string]string](t, a.call("POST", base+"/jobs", body, 202))
		if first["id"] != second["id"] {
			t.Fatal("duplicate submission")
		}
		return first["id"]
	}
	b := client{t, api.Router(), "user-b"}
	b.call("GET", base+"/jobs", "", 404)
	b.call("POST", base+"/jobs", "{}", 404)
	for i := 0; i < 6; i++ {
		a.call("POST", base+"/places", fmt.Sprintf(`{"provider_place_id":"place-%d"}`, i), 201)
	}
	r := jobs.Runner{DB: pool, Work: jobs.Work{Routes: &testRoutes{}}}
	id := enqueue(`"kind":"generate"`)
	result := make(chan error, 2)
	for range 2 {
		go func() { result <- r.Process(t.Context(), id) }()
	}
	for range 2 {
		if err := <-result; err != nil {
			t.Fatal(err)
		}
	}
	days := decodeData[[]domain.Day](t, a.call("GET", base+"/days", "", 200))
	for _, d := range days {
		if len(d.Activities) != 2 {
			t.Fatal(d)
		}
	}
	opt := enqueue(fmt.Sprintf(`"kind":"optimize","day":%q`, days[0].ID))
	if err := r.Process(t.Context(), opt); err != nil {
		t.Fatal(err)
	}
	days = decodeData[[]domain.Day](t, a.call("GET", base+"/days", "", 200))
	if days[0].Activities[0].StartTime == nil {
		t.Fatal("worker did not optimize")
	}
	mail := enqueue(`"kind":"gmail","message_id":"abc123","date":"2026-11-01","category":"Hotel"`)
	r.Work.Subject = func(context.Context, string, string) (string, error) { return "", errors.New("temporary failure") }
	if err := r.Process(t.Context(), mail); err == nil {
		t.Fatal("expected retry")
	}
	r.Work.Subject = func(_ context.Context, subject, id string) (string, error) {
		if subject != "user-a" || id != "abc123" {
			t.Fatal(subject, id)
		}
		return "Hotel confirmation", nil
	}
	for range 2 {
		if err := r.Process(t.Context(), mail); err != nil {
			t.Fatal(err)
		}
	}
	o := decodeData[domain.Organizer](t, a.call("GET", base+"/organizer", "", 200))
	if len(o.Reservations) != 1 || o.Reservations[0].Name != "Hotel confirmation" {
		t.Fatal(o)
	}
}

type testRoutes struct{}

func (*testRoutes) Matrix(_ context.Context, ids []string, _ routing.TravelMode, _ ...time.Time) ([][]int, error) {
	matrix := make([][]int, len(ids))
	for i := range ids {
		matrix[i] = make([]int, len(ids))
		for j := range ids {
			if i != j {
				matrix[i][j] = 10
			}
		}
	}
	return matrix, nil
}
