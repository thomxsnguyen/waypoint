package httpapi

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

type proofAuth struct{}

func (proofAuth) Verify(_ context.Context, token string) (string, error) { return token, nil }

func TestRedisReplica(t *testing.T) {
	schema := os.Getenv("WAYPOINT_PROOF_SCHEMA")
	if schema == "" {
		t.Skip("child process only")
	}
	cfg, err := pgxpool.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	opts, err := redis.ParseURL(os.Getenv("TEST_REDIS_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cache := redis.NewClient(opts)
	defer cache.Close()
	api := &API{Store: &store.Store{Pool: pool}, Auth: proofAuth{}, Redis: cache, Places: testPlaces{}, Origin: "http://localhost:3000"}
	server := httptest.NewServer(api.Router())
	defer server.Close()
	fmt.Println(server.URL)
	io.Copy(io.Discard, os.Stdin)
}

func replica(t *testing.T, schema string) string {
	url, _ := startReplica(t, schema)
	return url
}

func startReplica(t *testing.T, schema string) (string, func()) {
	cmd := exec.Command(os.Args[0], "-test.run=^TestRedisReplica$")
	cmd.Env = append(os.Environ(), "WAYPOINT_PROOF_SCHEMA="+schema)
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	killed := false
	t.Cleanup(func() {
		in.Close()
		if err := cmd.Wait(); err != nil && !killed {
			t.Error(err)
		}
	})
	scanner := bufio.NewScanner(out)
	if !scanner.Scan() {
		t.Fatal("replica did not start")
	}
	return scanner.Text(), func() {
		if err := cmd.Process.Kill(); err != nil {
			t.Fatal(err)
		}
		killed = true
	}
}

func TestRedisProof(t *testing.T) {
	if os.Getenv("TEST_REDIS_URL") == "" {
		t.Skip("requires fresh disposable Redis")
	}
	pool := database(t)
	schema := pool.Config().ConnConfig.RuntimeParams["search_path"]
	urls := []string{replica(t, schema), replica(t, schema)}
	api := &API{Store: &store.Store{Pool: pool}, Auth: proofAuth{}}
	handler := api.Router()
	paths := map[string]string{}
	for i := 0; i < 10; i++ {
		token := uuid.NewString()
		c := client{t, handler, token}
		trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
		paths[token] = "/api/v1/places/search?q=park&trip_id=" + trip.ID
	}
	httpClient := http.Client{Timeout: 5 * time.Second}
	run := func(users map[string]string, each, want int) {
		start := time.Now()
		counts := [2]map[int]int{{}, {}}
		for token, path := range users {
			for i := 0; i < each; i++ {
				idx := i % 2
				req, err := http.NewRequest("GET", urls[idx]+path, nil)
				if err != nil {
					t.Fatal(err)
				}
				req.Header.Set("Authorization", "Bearer "+token)
				res, err := httpClient.Do(req)
				if err != nil {
					t.Fatal(err)
				}
				io.Copy(io.Discard, res.Body)
				res.Body.Close()
				counts[idx][res.StatusCode]++
			}
		}
		accepted := counts[0][200] + counts[1][200]
		rejected := counts[0][429] + counts[1][429]
		t.Logf("replicas=%v accepted=%d rejected=%d", counts, accepted, rejected)
		if accepted != want || rejected != each*len(users)-want || time.Since(start) >= time.Minute {
			t.Fatal("quota mismatch or window elapsed")
		}
	}
	run(map[string]string{uuid.NewString(): "/api/v1/trips"}, 300, 240)
	run(paths, 210, 2000)
}
