package routing

import (
	"context"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"os"
	"testing"
	"time"
)

type countingMatrix struct{ calls int }

func (p *countingMatrix) Matrix(context.Context, []string, TravelMode, ...time.Time) ([][]int, error) {
	p.calls++
	return [][]int{{0, 2}, {5, 0}}, nil
}
func TestRedisMatrixAndSharedBudget(t *testing.T) {
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("TEST_REDIS_URL required")
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	first, second := redis.NewClient(opts), redis.NewClient(opts)
	defer first.Close()
	defer second.Close()
	source := &countingMatrix{}
	a := CachedMatrix{source, first, time.Minute}
	b := CachedMatrix{source, second, time.Minute}
	ids := []string{uuid.NewString(), "second"}
	ctx := t.Context()
	for _, p := range []CachedMatrix{a, b} {
		m, err := p.Matrix(ctx, ids, Walk)
		if err != nil || len(m) != 2 || m[1][0] != 5 {
			t.Fatal(m, err)
		}
	}
	if source.calls != 1 {
		t.Fatal("second replica missed cache")
	}
	_, err = b.Matrix(ctx, ids, Drive)
	if err != nil || source.calls != 2 {
		t.Fatal("mode collision", err)
	}
	if !Allow(ctx, first, ids[0], 1, 1) || Allow(ctx, second, ids[0], 1, 1) {
		t.Fatal("replicas did not share quota")
	}
}
