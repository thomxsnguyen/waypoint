package routing

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

// Opt-in only: this test makes paid Google requests (12 matrix elements).
// Credentials and place IDs must be supplied through the environment, never logs.
func TestLiveGoogleRoutes(t *testing.T) {
	if os.Getenv("WAYPOINT_LIVE_ROUTES") != "1" {
		t.Skip("live provider smoke disabled")
	}
	key := os.Getenv("GOOGLE_ROUTES_SERVER_API_KEY")
	ids := strings.Split(os.Getenv("ROUTES_SMOKE_PLACE_IDS"), ",")
	if key == "" || len(ids) != 2 || ids[0] == "" || ids[1] == "" || ids[0] == ids[1] {
		t.Fatal("live smoke requires a server key and two distinct place IDs")
	}
	provider := NewGoogle(key)
	for _, mode := range []TravelMode{Walk, Drive, Transit} {
		t.Run(string(mode), func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var departure []time.Time
			if mode == Transit {
				departure = []time.Time{time.Now().Add(time.Hour)}
			}
			matrix, err := provider.Matrix(ctx, ids, mode, departure...)
			if err != nil {
				t.Fatal(err)
			}
			if matrix[0][1] < 0 && matrix[1][0] < 0 {
				t.Fatal("no route found; choose an accessible nearby smoke-test pair")
			}
			stops := []Stop{{ID: "first", Duration: 30}, {ID: "second", Duration: 30}}
			proposal, err := Propose(ctx, stops, matrix, 0, 1440)
			if err != nil || len(proposal.Proposed.Conflicts) > 0 {
				t.Fatalf("live matrix did not produce feasible controlled schedule: %v", err)
			}
			t.Logf("provider response valid; proposed travel %d minutes", proposal.Proposed.TravelMinutes)
		})
	}
}
