package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

type inviteAuth struct{}

func (inviteAuth) Verify(_ context.Context, token string) (string, error) {
	if token == "owner" || strings.HasPrefix(token, "guest-") {
		return token, nil
	}
	return "", errors.New("unknown")
}

func TestShareInvitationLifecycle(t *testing.T) {
	pool := database(t)
	a := &API{Store: &store.Store{Pool: pool}, Auth: testAuth{}, Places: testPlaces{}}
	h := a.Router()
	owner, guest := client{t, h, "user-a"}, client{t, h, "user-b"}
	trip := decodeData[domain.Trip](t, owner.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	const accept = "/api/v1/trip-invites/accept"
	guest.call("GET", base+"/sharing", "", 404)
	guest.call("POST", base+"/invites", `{"role":"viewer"}`, 404)
	owner.call("POST", base+"/invites", `{"role":"owner"}`, 400)
	invite := func() store.Invitation {
		return decodeData[store.Invitation](t, owner.call("POST", base+"/invites", `{"role":"editor"}`, 201))
	}
	claim := func(i store.Invitation) string {
		return fmt.Sprintf(`{"token":%q,"display_name":"  Jamie  "}`, i.Token)
	}
	i := invite()
	if len(i.Token) != 43 || i.ID == "" || i.ExpiresAt.IsZero() {
		t.Fatal("missing invitation")
	}
	pending := string(owner.call("GET", base+"/sharing", "", 200))
	if strings.Contains(pending, i.Token) || !strings.Contains(pending, i.ID) {
		t.Fatal("incorrect invitation list")
	}
	guest.call("DELETE", base+"/invites/"+i.ID, "", 404)
	owner.call("DELETE", base+"/invites/"+i.ID, "", 204)
	guest.call("POST", accept, claim(i), 404)
	i = invite()
	if _, err := pool.Exec(t.Context(), `UPDATE trip_invites SET expires_at=now() WHERE id=$1`, i.ID); err != nil {
		t.Fatal(err)
	}
	guest.call("POST", accept, claim(i), 404)
	i = invite()
	client{t, h, ""}.call("POST", accept, claim(i), 401)
	owner.call("POST", accept, claim(i), 409)
	guest.call("POST", accept, strings.Replace(claim(i), "Jamie", "", 1), 400)
	joined := decodeData[store.Membership](t, guest.call("POST", accept, claim(i), 200))
	if joined.TripID != trip.ID || joined.Role != "editor" {
		t.Fatal(joined)
	}
	guest.call("POST", accept, claim(i), 404)
	roster := decodeData[store.Sharing](t, owner.call("GET", base+"/sharing", "", 200))
	if len(roster.Members) != 1 || roster.Members[0].DisplayName != "Jamie" || len(roster.Invites) != 0 {
		t.Fatal(roster)
	}
	guest.call("POST", accept, claim(invite()), 409)
	guest.call("GET", base+"/sharing", "", 404)
	guest.call("POST", base+"/invites", `{"role":"editor"}`, 404)
	member := base + "/members/" + roster.Members[0].UserID
	guest.call("PATCH", member, `{"role":"viewer"}`, 404)
	guest.call("DELETE", member, "", 404)
	owner.call("PATCH", member, `{"role":"owner"}`, 400)
	owner.call("PATCH", member, `{"role":"viewer"}`, 204)
	roster = decodeData[store.Sharing](t, owner.call("GET", base+"/sharing", "", 200))
	if len(roster.Members) != 1 || roster.Members[0].Role != "viewer" {
		t.Fatal(roster)
	}
	owner.call("DELETE", member, "", 204)
	guest.call("GET", base, "", 404)
	owner.call("DELETE", base, "", 204)
}

func TestSingleUseTripInvite(t *testing.T) {
	pool := database(t)
	h := (&API{Store: &store.Store{Pool: pool}, Auth: inviteAuth{}}).Router()
	owner := client{t, h, "owner"}
	trip := decodeData[domain.Trip](t, owner.call("POST", "/api/v1/trips", tripBody, 201))
	invite := decodeData[store.Invitation](t, owner.call("POST", "/api/v1/trips/"+trip.ID+"/invites", `{"role":"viewer"}`, 201))
	const n = 20
	var wg sync.WaitGroup
	start := make(chan struct{})
	results := make(chan int, n)
	for i := range n {
		wg.Go(func() {
			req := httptest.NewRequest("POST", "/api/v1/trip-invites/accept", strings.NewReader(fmt.Sprintf(`{"token":%q,"display_name":"Guest"}`, invite.Token)))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", fmt.Sprintf("Bearer guest-%d", i))
			w := httptest.NewRecorder()
			<-start
			h.ServeHTTP(w, req)
			results <- w.Code
		})
	}
	close(start)
	wg.Wait()
	close(results)
	counts := map[int]int{}
	for status := range results {
		counts[status]++
	}
	var members int
	if err := pool.QueryRow(t.Context(), `SELECT count(*) FROM trip_members WHERE trip_id=$1 AND role='viewer'`, trip.ID).Scan(&members); err != nil {
		t.Fatal(err)
	}
	if counts[200] != 1 || counts[404] != n-1 || members != 1 {
		t.Fatal(counts, members)
	}
	t.Logf("accounts=%d accepted=%d denied=%d memberships=%d", n, counts[200], counts[404], members)
}
