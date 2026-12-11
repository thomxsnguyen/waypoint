package routing

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"github.com/redis/go-redis/v9"
	"time"
)

// CachedMatrix is opt-in for provider agreements that permit caching.
type CachedMatrix struct {
	Source MatrixProvider
	Redis  *redis.Client
	TTL    time.Duration
}

func (c CachedMatrix) Matrix(ctx context.Context, ids []string, mode TravelMode, departures ...time.Time) ([][]int, error) {
	raw, err := json.Marshal([]any{ids, mode, departures})
	if err != nil {
		return nil, err
	}
	key := fmt.Sprintf("waypoint:matrix:v1:%x", sha256.Sum256(raw))
	var matrix [][]int
	if val, err := c.Redis.Get(ctx, key).Bytes(); err == nil && json.Unmarshal(val, &matrix) == nil && validCachedMatrix(matrix, len(ids)) {
		return matrix, nil
	}
	matrix, err = c.Source.Matrix(ctx, ids, mode, departures...)
	if err == nil {
		if raw, e := json.Marshal(matrix); e == nil {
			c.Redis.Set(ctx, key, raw, c.TTL)
		}
	}
	return matrix, err
}
func validCachedMatrix(m [][]int, n int) bool {
	if len(m) != n {
		return false
	}
	for i, row := range m {
		if len(row) != n {
			return false
		}
		for j, v := range row {
			if v < -1 || v > 1440 || i == j && v != 0 {
				return false
			}
		}
	}
	return true
}

var increment = redis.NewScript("local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n+tonumber(ARGV[1])>tonumber(ARGV[2]) then return 0 end; redis.call('INCRBY',KEYS[1],ARGV[1]); if redis.call('PTTL',KEYS[1])<0 then redis.call('PEXPIRE',KEYS[1],60000) end; return 1")

func Allow(ctx context.Context, c *redis.Client, key string, cost, max int) bool {
	n, err := increment.Run(ctx, c, []string{"waypoint:limit:" + key}, cost, max).Int()
	return err == nil && n == 1
}
