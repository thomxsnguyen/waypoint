//go:build e2e

// This executable exists only for deterministic browser tests. It is never
// built by the production Dockerfile or cmd/api. Production has no auth bypass.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	"waypoint/internal/domain"
	"waypoint/internal/httpapi"

	"waypoint/internal/store"
	"waypoint/migrations"
)

type testAuth struct{}
type trialKey struct{}

func (testAuth) Verify(ctx context.Context, token string) (string, error) {
	if token == "e2e-user-a" || token == "e2e-user-b" {
		trial, _ := ctx.Value(trialKey{}).(string)
		return token + trial, nil
	}
	return "", errors.New("invalid test session")
}

type testPlaces struct{}

var coffee = domain.Place{Provider: "google", ProviderPlaceID: "tokyo-qa-coffee", Name: "QA Coffee", PrimaryType: "cafe", Address: "Ueno, Tokyo", Location: &domain.Location{Lat: 35.717, Lng: 139.776}, Attributions: []domain.Attribution{}}

var fixtures = []domain.Place{
	{Provider: "google", ProviderPlaceID: "tokyo-museum", Rating: new(4.6), UserRatingCount: new(820), Name: "Tokyo National Museum", Address: "Ueno Park, Tokyo", Location: &domain.Location{Lat: 35.7188, Lng: 139.7765}, ExternalURL: "https://maps.google.com/", Attributions: []domain.Attribution{}},
	{Provider: "google", ProviderPlaceID: "sensoji", Name: "Sensō-ji", Address: "Asakusa, Tokyo", Location: &domain.Location{Lat: 35.7148, Lng: 139.7967}, ExternalURL: "https://maps.google.com/", Attributions: []domain.Attribution{}},
}

// Geographic fixtures for the one-day San Diego browser journey.
var sanDiegoPlaces = []domain.Place{
	{Provider: "google", ProviderPlaceID: "sd-0", Name: "Balboa Park", Address: "San Diego, CA", Location: &domain.Location{Lat: 32.734, Lng: -117.144}, Attributions: []domain.Attribution{}},
	{Provider: "google", ProviderPlaceID: "sd-1", Name: "San Diego Zoo", Address: "San Diego, CA", Location: &domain.Location{Lat: 32.736, Lng: -117.15}, Attributions: []domain.Attribution{}},
	{Provider: "google", ProviderPlaceID: "sd-2", Name: "La Jolla Cove", Address: "San Diego, CA", Location: &domain.Location{Lat: 32.85, Lng: -117.27}, Attributions: []domain.Attribution{}},
	{Provider: "google", ProviderPlaceID: "sd-3", Name: "USS Midway", Address: "San Diego, CA", Location: &domain.Location{Lat: 32.714, Lng: -117.175}, Attributions: []domain.Attribution{}},
	{Provider: "google", ProviderPlaceID: "sd-4", Name: "Old Town", Address: "San Diego, CA", Location: &domain.Location{Lat: 32.755, Lng: -117.197}, Attributions: []domain.Attribution{}},
}

func (testPlaces) Search(ctx context.Context, q, destination string) ([]domain.Place, error) {
	switch q {
	case "outage":
		return nil, &domain.Error{Status: 503, Code: "PLACES_UNAVAILABLE", Message: "Google Places is temporarily unavailable. Try again."}
	case "nothing":
		return []domain.Place{}, nil
	}
	if strings.Contains(strings.ToLower(destination), "tokyo") && strings.Contains(strings.ToLower(q), "coffee") {
		return []domain.Place{coffee}, nil
	}
	if strings.Contains(strings.ToLower(destination), "san diego") {
		matches := []domain.Place{}
		for _, place := range sanDiegoPlaces {
			if strings.Contains(strings.ToLower(place.Name), strings.ToLower(q)) {
				matches = append(matches, place)
			}
		}
		return matches, nil
	}
	return fixtures, nil
}
func (testPlaces) Details(ctx context.Context, id string) (domain.Place, error) {
	if id == coffee.ProviderPlaceID {
		return coffee, nil
	}
	for _, p := range sanDiegoPlaces {
		if p.ProviderPlaceID == id {
			return p, nil
		}
	}
	for _, p := range fixtures {
		if p.ProviderPlaceID == id {
			return p, nil
		}
	}
	return domain.Place{}, errors.New("unavailable")
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	raw := os.Getenv("TEST_DATABASE_URL")
	if raw == "" {
		return errors.New("TEST_DATABASE_URL is required")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cfg, err := pgxpool.ParseConfig(raw)
	if err != nil {
		return err
	}
	if !strings.HasSuffix(cfg.ConnConfig.Database, "_test") {
		return errors.New("E2E requires a database name ending in _test")
	}
	admin, err := pgxpool.New(ctx, raw)
	if err != nil {
		return err
	}
	defer admin.Close()
	schema := "e2e_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if _, err = admin.Exec(ctx, `CREATE SCHEMA `+schema); err != nil {
		return err
	}
	defer func() { _, _ = admin.Exec(context.Background(), `DROP SCHEMA `+schema+` CASCADE`) }()
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err = migrations.Up(ctx, pool); err != nil {
		return err
	}
	api := &httpapi.API{Store: &store.Store{Pool: pool}, Auth: testAuth{}, Places: testPlaces{}, Origin: "http://localhost:3100"}
	port := "18080"
	if os.Getenv("WAYPOINT_LIVE_E2E") == "1" {
		port = "18081"
		api.ModelURL = "http://127.0.0.1:18434"
		api.ModelName = "qwen2.5:1.5b"
		if os.Getenv("WAYPOINT_NATIVE_E2E") == "1" {
			port = "18082"
			api.ModelURL = "http://127.0.0.1:18435"
			api.ModelName = os.Getenv("OLLAMA_MODEL")
			if api.ModelName == "" {
				return errors.New("set OLLAMA_MODEL for the native evaluation")
			}
		}
	}
	router := api.Router()
	// Only the day generator gets an extraction fixture. Leave the offline
	// assistant available for tests of its fallback and recovery behaviour.
	if port == "18080" {
		model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body struct{ Prompt string }
			if json.NewDecoder(r.Body).Decode(&body) != nil || !strings.HasPrefix(body.Prompt, "Extract a single day plan") {
				http.Error(w, "unexpected model request", 400)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"done": true, "response": `{"Date":"","Start":"09:00","End":"17:00","Search":"local attractions"}`})
		}))
		defer model.Close()
		planning := &httpapi.API{Store: api.Store, Auth: api.Auth, Places: api.Places, Origin: api.Origin, ModelURL: model.URL, ModelName: "fixture"}
		mux := http.NewServeMux()
		mux.Handle("/api/v1/trips/{trip}/days/{day}/generate-plan", planning.Router())
		mux.Handle("/", router)
		router = mux
	}
	// Browser and setup requests share a per-test suffix. Keep both travelers
	// isolated across cases without changing the production authentication path.
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, raw, ok := strings.Cut(r.UserAgent(), "WaypointQA/"); ok {
			if trial, err := uuid.Parse(raw); err == nil {
				r = r.WithContext(context.WithValue(r.Context(), trialKey{}, trial.String()))
				// Public intake counts by client address, before authentication.
				// Give each synthetic browser its own address so concurrent cases
				// don't spend each other's quota. Keep the live model on loopback.
				if port == "18080" && r.URL.Path == "/api/v1/planner-chat" {
					r.RemoteAddr = fmt.Sprintf("[2001:db8::%x:%x]:1", trial[0:2], trial[2:4])
				}
			}
		}
		router.ServeHTTP(w, r)
	})
	server := &http.Server{Addr: "127.0.0.1:" + port, Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	errs := make(chan error, 1)
	go func() { fmt.Println("E2E API ready on " + port); errs <- server.ListenAndServe() }()
	select {
	case err = <-errs:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(shutdown)
	}
}
