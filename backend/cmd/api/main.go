package main

import (
	"context"
	"errors"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	"waypoint/internal/auth"
	"waypoint/internal/httpapi"
	"waypoint/internal/jobs"
	"waypoint/internal/places"
	"waypoint/internal/routing"
	"waypoint/internal/store"
	"waypoint/migrations"
)

func main() {
	if err := run(); err != nil {
		slog.Error("startup failed", "error", err)
		os.Exit(1)
	}
}
func run() error {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	startup, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is required")
	}
	pool, err := pgxpool.New(startup, databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err = pool.Ping(startup); err != nil {
		return err
	}
	if err = migrations.Up(startup, pool); err != nil {
		return err
	}
	origin := os.Getenv("CORS_ALLOWED_ORIGIN")
	verifier, err := auth.NewClerk(os.Getenv("CLERK_SECRET_KEY"), os.Getenv("AUTH_ISSUER"), os.Getenv("AUTH_AUDIENCE"), origin)
	if err != nil {
		return err
	}
	var cache *redis.Client
	if url := os.Getenv("REDIS_URL"); url != "" {
		options, e := redis.ParseURL(url)
		if e != nil {
			return errors.New("invalid REDIS_URL")
		}
		cache = redis.NewClient(options)
		defer cache.Close()
		if e = cache.Ping(startup).Err(); e != nil {
			return e
		}
	}
	var routes routing.MatrixProvider = routing.NewGoogle(os.Getenv("GOOGLE_ROUTES_SERVER_API_KEY"))
	if ttl := os.Getenv("ROUTE_CACHE_TTL"); ttl != "" && ttl != "0" {
		d, e := time.ParseDuration(ttl)
		if e != nil || d <= 0 || cache == nil {
			return errors.New("ROUTE_CACHE_TTL requires a positive duration and REDIS_URL")
		}
		routes = routing.CachedMatrix{Source: routes, Redis: cache, TTL: d}
	}
	queueURL := os.Getenv("SQS_QUEUE_URL")
	if os.Getenv("WAYPOINT_ROLE") == "worker" {
		if queueURL == "" || cache == nil {
			return errors.New("worker requires SQS_QUEUE_URL and REDIS_URL")
		}
		cfg, e := config.LoadDefaultConfig(startup)
		if e != nil {
			return e
		}
		runner := jobs.Runner{DB: pool, Queue: sqs.NewFromConfig(cfg), URL: queueURL, Work: jobs.Work{Routes: routes, Redis: cache, Subject: jobs.GmailSubject}}
		runner.Run(ctx)
		return nil
	}
	api := &httpapi.API{ModelURL: os.Getenv("OLLAMA_BASE_URL"), ModelName: os.Getenv("OLLAMA_MODEL"), Store: &store.Store{Pool: pool}, Auth: verifier, Places: places.NewGoogle(os.Getenv("GOOGLE_MAPS_SERVER_API_KEY")), Origin: origin, Redis: cache, JobsEnabled: queueURL != ""}
	if key := os.Getenv("OPENAI_API_KEY"); key != "" {
		api.OpenAIKey = key
		api.ModelURL = "https://api.openai.com/v1"
		api.ModelName = os.Getenv("OPENAI_MODEL")
		if api.ModelName == "" {
			return errors.New("OPENAI_MODEL is required when OPENAI_API_KEY is set")
		}
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{Addr: ":" + port, Handler: api.Router(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16 << 10}
	stopped := make(chan error, 1)
	go func() { slog.Info("API listening", "port", port); stopped <- server.ListenAndServe() }()
	select {
	case err = <-stopped:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		shutdown, done := context.WithTimeout(context.Background(), 10*time.Second)
		defer done()
		return server.Shutdown(shutdown)
	}
	return nil
}
