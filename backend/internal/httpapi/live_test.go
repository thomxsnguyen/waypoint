package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/google/uuid"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

const liveOrigin = "http://localhost:3000"

func openLive(t *testing.T, server, trip, token string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, server+"/api/v1/trips/"+trip+"/live",
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {liveOrigin}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	if err := wsjson.Write(ctx, conn, map[string]string{"token": token}); err != nil {
		t.Fatal(err)
	}
	return conn
}

func nextStamp(t *testing.T, conn *websocket.Conn, timeout time.Duration) tripStamp {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), timeout)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Do not expose trip contents or user data in a notification.
	var stamp tripStamp
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&stamp); err != nil {
		t.Fatal(err)
	}
	return stamp
}

func expectLiveClose(t *testing.T, conn *websocket.Conn, status websocket.StatusCode) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	if _, _, err := conn.Read(ctx); err == nil || ctx.Err() != nil || websocket.CloseStatus(err) != status {
		t.Fatalf("expected socket close %d, observed %v", status, err)
	}
}

func TestLiveLocal(t *testing.T) {
	pool := database(t)
	api := &API{Store: &store.Store{Pool: pool}, Auth: testAuth{}, Origin: liveOrigin}
	server := httptest.NewServer(api.Router())
	defer server.Close()
	owner := client{t, server.Config.Handler, "user-a"}
	trip := decodeData[domain.Trip](t, owner.call("POST", "/api/v1/trips", tripBody, 201))
	path := "/api/v1/trips/" + trip.ID
	for _, origin := range []string{"", "https://unknown.example"} {
		_, res, err := websocket.Dial(t.Context(), server.URL+path+"/live",
			&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}})
		if err == nil || res == nil || res.StatusCode != 403 {
			t.Fatalf("expected forbidden origin %q, got %v", origin, err)
		}
	}
	expectLiveClose(t, openLive(t, server.URL, trip.ID, "forged"), 4401)
	expectLiveClose(t, openLive(t, server.URL, trip.ID, "user-b"), 4404)
	conn := openLive(t, server.URL, trip.ID, "user-a")
	initial := nextStamp(t, conn, 3*time.Second)
	if initial.Role != "owner" || initial.Shared {
		t.Fatal(initial)
	}
	// The invitation transaction publishes an in-process hint without Redis.
	invite := decodeData[store.Invitation](t, owner.call("POST", path+"/invites", `{"role":"viewer"}`, 201))
	member := client{t, server.Config.Handler, "user-b"}
	member.call("POST", "/api/v1/trip-invites/accept", fmt.Sprintf(`{"token":%q,"display_name":"Pat"}`, invite.Token), 200)
	shared := nextStamp(t, conn, 3*time.Second)
	if !shared.Shared || shared.Revision <= initial.Revision {
		t.Fatal(shared)
	}
	// Simulate a committed change with no notification, e.g. a worker write.
	if _, err := pool.Exec(t.Context(), "UPDATE trips SET name='Revised' WHERE id=$1", trip.ID); err != nil {
		t.Fatal(err)
	}
	if current := nextStamp(t, conn, 8*time.Second); current.Revision <= shared.Revision {
		t.Fatal("missed a committed change", current)
	}
}

func liveRequest(t *testing.T, server, token, method, path, body string, want int) json.RawMessage {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, server+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != want {
		t.Fatalf("%s %s got %d want %d", method, path, res.StatusCode, want)
	}
	var out struct{ Data json.RawMessage }
	if want != 204 {
		if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
			t.Fatal(err)
		}
	}
	return out.Data
}

// Two Go processes serve the same trip using PostgreSQL and Redis.
// Each push must arrive before the 5s reconciliation tick.
func TestLiveFailover(t *testing.T) {
	if os.Getenv("TEST_REDIS_URL") == "" {
		t.Skip("requires disposable Redis")
	}
	pool := database(t)
	schema := pool.Config().ConnConfig.RuntimeParams["search_path"]
	a := replica(t, schema)
	b, kill := startReplica(t, schema)
	owner, editor := uuid.NewString(), uuid.NewString()
	trip := decodeData[domain.Trip](t, liveRequest(t, a, owner, "POST", "/api/v1/trips", tripBody, 201))
	path := "/api/v1/trips/" + trip.ID
	invite := decodeData[store.Invitation](t, liveRequest(t, a, owner, "POST", path+"/invites", `{"role":"editor"}`, 201))
	liveRequest(t, b, editor, "POST", "/api/v1/trip-invites/accept", fmt.Sprintf(`{"token":%q,"display_name":"Lee"}`, invite.Token), 200)
	sharing := decodeData[store.Sharing](t, liveRequest(t, a, owner, "GET", path+"/sharing", "", 200))
	member := path + "/members/" + sharing.Members[0].UserID
	days := decodeData[[]domain.Day](t, liveRequest(t, a, owner, "GET", path+"/days", "", 200))
	activities := "/api/v1/days/" + days[0].ID + "/activities"
	conn := openLive(t, b, trip.ID, editor)
	before := nextStamp(t, conn, 3*time.Second)
	if !before.Shared || before.Role != "editor" {
		t.Fatal(before)
	}
	start := time.Now()
	liveRequest(t, a, owner, "POST", activities, `{"name":"Lunch"}`, 201)
	after := nextStamp(t, conn, 3*time.Second)
	latency := time.Since(start)
	if after.Revision <= before.Revision || latency >= 4*time.Second {
		t.Fatalf("missed Redis hint in %s, %v -> %v", latency, before, after)
	}
	kill()
	expectLiveClose(t, conn, -1)
	liveRequest(t, a, owner, "POST", activities, `{"name":"Museum"}`, 201)
	rejoined := openLive(t, a, trip.ID, editor)
	recovered := nextStamp(t, rejoined, 3*time.Second)
	days = decodeData[[]domain.Day](t, liveRequest(t, a, editor, "GET", path+"/days", "", 200))
	if recovered.Revision <= after.Revision || len(days[0].Activities) != 2 {
		t.Fatal("reconnect missed a committed edit")
	}
	liveRequest(t, a, owner, "PATCH", member, `{"role":"viewer"}`, 204)
	if current := nextStamp(t, rejoined, 3*time.Second); current.Role != "viewer" {
		t.Fatal(current)
	}
	liveRequest(t, a, owner, "DELETE", member, "", 204)
	expectLiveClose(t, rejoined, 4404)
	expectLiveClose(t, openLive(t, a, trip.ID, editor), 4404)
	liveRequest(t, a, editor, "GET", path+"/days", "", 404)
	t.Logf("replicas=2 write_to_push=%s replica_killed=1 reconnect_activities=2 demoted=viewer revoked_socket=4404 revoked_http=404", latency)
}
