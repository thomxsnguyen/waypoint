package httpapi

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"waypoint/internal/domain"
)

// One Redis subscription per active replica. Hints carry only trip IDs.
// Slow readers can skip intermediate hints since every wakeup reads PostgreSQL.
const liveChannel = "waypoint:trip-changed"

type tripHub struct {
	mu      sync.Mutex
	readers map[string]map[chan struct{}]struct{}
	sub     *redis.PubSub
}

func (h *tripHub) wake(trip string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for reader := range h.readers[trip] {
		select {
		case reader <- struct{}{}:
		default:
		}
	}
}

func (h *tripHub) watch(ctx context.Context, cache *redis.Client, trip string) (<-chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.readers == nil {
		h.readers = make(map[string]map[chan struct{}]struct{})
	}
	if cache != nil && h.sub == nil {
		// Subscribe before reading the initial revision so a racing write
		// is reflected in either the snapshot or a queued hint.
		sub := cache.Subscribe(ctx, liveChannel)
		if _, err := sub.ReceiveTimeout(ctx, time.Second); err != nil {
			sub.Close()
		} else {
			h.sub = sub
			go func() {
				for message := range sub.Channel() {
					h.wake(message.Payload)
				}
			}()
		}
	}
	if h.readers[trip] == nil {
		h.readers[trip] = make(map[chan struct{}]struct{})
	}
	reader := make(chan struct{}, 1)
	h.readers[trip][reader] = struct{}{}
	return reader, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.readers[trip], reader)
		if len(h.readers[trip]) == 0 {
			delete(h.readers, trip)
		}
		if len(h.readers) == 0 && h.sub != nil {
			h.sub.Close()
			h.sub = nil
		}
	}
}

// Run after commit. A missed hint never invalidates a committed edit.
func (a *API) publishTrip(ctx context.Context, trip string) {
	if a.Redis != nil {
		ctx, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		if a.Redis.Publish(ctx, liveChannel, trip).Err() == nil {
			return
		}
	}
	a.live.wake(trip)
}

type tripStamp struct {
	Revision int64  `json:"revision"`
	Role     string `json:"role"`
	Shared   bool   `json:"shared"`
}

// Only revision metadata crosses the socket. Reading the actual itinerary
// still requires a fresh, authorized HTTP request.
func (a *API) liveTrip(w http.ResponseWriter, r *http.Request) {
	if a.Origin == "" || r.Header.Get("Origin") != a.Origin {
		http.Error(w, "A trusted origin is required.", http.StatusForbidden)
		return
	}
	id, err := uuid.Parse(r.PathValue("trip"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{a.Origin}})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(8192)
	// The upgraded connection owns its lifetime. Keep the synthetic or
	// production verification context, not the HTTP request's 20s deadline.
	base := context.WithoutCancel(r.Context())
	start, cancel := context.WithTimeout(base, 5*time.Second)
	defer cancel()
	// Browser WebSockets can't set Authorization. Keep tokens out of URLs,
	// handshake headers and logs by using one initial frame.
	var login struct{ Token string }
	if err := wsjson.Read(start, conn, &login); err != nil {
		return
	}
	subject, err := a.Auth.Verify(start, login.Token)
	if err != nil || login.Token == "" {
		conn.Close(4401, "Sign in again.")
		return
	}
	if !a.allow(start, subject, 1, 240) {
		conn.Close(4429, "Try again later.")
		return
	}
	actor, err := a.Store.User(start, subject)
	if err != nil {
		conn.Close(websocket.StatusInternalError, "Try again later.")
		return
	}
	trip := id.String()
	wake, stop := a.live.watch(start, a.Redis, trip)
	defer stop()
	cancel()

	ctx := conn.CloseRead(base)
	// Reconcile worker writes, dropped Redis hints and revoked access.
	reconcile := time.NewTicker(5 * time.Second)
	defer reconcile.Stop()
	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	var last tripStamp
	for {
		check, done := context.WithTimeout(ctx, 5*time.Second)
		view, err := a.Store.VisibleTrip(check, actor, trip)
		done()
		if e, ok := errors.AsType[*domain.Error](err); ok && e.Status == 404 {
			conn.Close(4404, "Trip unavailable.")
			return
		}
		if err != nil {
			conn.Close(websocket.StatusInternalError, "Try again later.")
			return
		}
		current := tripStamp{Revision: view.LiveRevision, Role: view.Role, Shared: view.Shared}
		if current != last {
			send, done := context.WithTimeout(ctx, 5*time.Second)
			err = wsjson.Write(send, conn, current)
			done()
			if err != nil {
				return
			}
			last = current
		}
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
			ping, done := context.WithTimeout(ctx, 5*time.Second)
			err = conn.Ping(ping)
			done()
			if err != nil {
				return
			}
		case <-wake:
		case <-reconcile.C:
		}
		if verified, err := a.Auth.Verify(ctx, login.Token); err != nil || verified != subject {
			conn.Close(4401, "Sign in again.")
			return
		}
	}
}
