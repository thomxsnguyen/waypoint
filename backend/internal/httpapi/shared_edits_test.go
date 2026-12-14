package httpapi

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func sharedItinerary(t *testing.T) (*store.Store, client, client, string) {
	t.Helper()
	db := &store.Store{Pool: database(t)}
	h := (&API{Store: db, Auth: testAuth{}, Places: testPlaces{}, JobsEnabled: true}).Router()
	owner, editor := client{t, h, "user-a"}, client{t, h, "user-b"}
	trip := decodeData[domain.Trip](t, owner.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	invite := decodeData[store.Invitation](t, owner.call("POST", base+"/invites", `{"role":"editor"}`, 201))
	editor.call("POST", "/api/v1/trip-invites/accept", fmt.Sprintf(`{"token":%q,"display_name":"Alex"}`, invite.Token), 200)
	return db, owner, editor, trip.ID
}

func TestSharedItineraryPermissions(t *testing.T) {
	_, owner, editor, id := sharedItinerary(t)
	base := "/api/v1/trips/" + id
	own := decodeData[domain.Trip](t, owner.call("GET", base, "", 200))
	guest := decodeData[domain.Trip](t, editor.call("GET", base, "", 200))
	list := decodeData[[]store.TripSummary](t, editor.call("GET", "/api/v1/trips?q=tokyo&status=Draft", "", 200))
	if !own.Shared || own.Role != "owner" || own.Description != "Autumn" || guest.Role != "editor" || !guest.Shared || guest.Description != "" || len(list) != 1 || list[0].Trip != guest {
		t.Fatal(own, guest, list)
	}
	editor.call("GET", "/api/v1/places/search?trip_id="+id+"&q=museum", "", 200)
	place := decodeData[domain.SavedPlace](t, editor.call("POST", base+"/places", `{"provider_place_id":"museum"}`, 201))
	days := decodeData[[]domain.Day](t, editor.call("GET", base+"/days", "", 200))
	day := "/api/v1/days/" + days[0].ID
	stop := decodeData[domain.Activity](t, editor.call("POST", day+"/activities", fmt.Sprintf(`{"saved_place_id":%q}`, place.ID), 201))
	path := "/api/v1/activities/" + stop.ID
	after := decodeData[domain.Trip](t, owner.call("GET", base, "", 200))
	if after.LiveRevision <= own.LiveRevision {
		t.Fatal("trip revision did not advance")
	}

	// Sharing an itinerary must not grant access to private trip workflows.
	editor.call("PATCH", base, `{"name":"Changed"}`, 404)
	editor.call("DELETE", base, "", 404)
	editor.call("PATCH", base+"/places/"+place.ID, `{"notes":"New"}`, 404)
	editor.call("DELETE", base+"/places/"+place.ID, "", 404)
	editor.call("GET", base+"/organizer", "", 404)
	editor.call("PUT", base+"/organizer", `{"revision":0,"expenses":[],"reservations":[],"packing":[],"destinations":[]}`, 404)
	editor.call("GET", base+"/jobs", "", 404)
	editor.call("POST", base+"/jobs", "{}", 404)
	editor.call("POST", base+"/suggestions", "{}", 404)
	editor.call("POST", base+"/days/"+days[0].ID+"/generate-plan", "{}", 404)
	editor.call("POST", base+"/days/"+days[0].ID+"/assistant", "{}", 404)
	editor.call("POST", day+"/assistant-plan", "{}", 404)

	// Even an editor who owns a second trip cannot mix their IDs.
	other := decodeData[domain.Trip](t, editor.call("POST", "/api/v1/trips", tripBody, 201))
	otherBase := "/api/v1/trips/" + other.ID
	otherDay := decodeData[[]domain.Day](t, editor.call("GET", otherBase+"/days", "", 200))[0]
	otherPlace := decodeData[domain.SavedPlace](t, editor.call("POST", otherBase+"/places", `{"provider_place_id":"park"}`, 201))
	editor.call("POST", day+"/activities", fmt.Sprintf(`{"saved_place_id":%q}`, otherPlace.ID), 400)
	editor.call("PATCH", path, fmt.Sprintf(`{"day_id":%q,"revision":%d}`, otherDay.ID, stop.Revision), 404)

	member := base + "/members/" + decodeData[store.Sharing](t, owner.call("GET", base+"/sharing", "", 200)).Members[0].UserID
	owner.call("PATCH", member, `{"role":"viewer"}`, 204)
	if got := decodeData[domain.Trip](t, editor.call("GET", base, "", 200)); got.Role != "viewer" {
		t.Fatal(got)
	}
	places := decodeData[[]domain.SavedPlace](t, editor.call("GET", base+"/places", "", 200))
	view := decodeData[[]domain.Day](t, editor.call("GET", base+"/days", "", 200))
	if len(places) != 1 || places[0].ID != place.ID || len(view[0].Activities) != 1 || view[0].Activities[0].ID != stop.ID {
		t.Fatal(places, view)
	}
	editor.call("POST", base+"/places", `{"provider_place_id":"park"}`, 404)
	editor.call("POST", day+"/activities", `{"name":"Lunch"}`, 404)
	editor.call("PATCH", path, `{"notes":"New","revision":0}`, 404)
	editor.call("DELETE", path+"?revision=0", "", 404)
	editor.call("PUT", day+"/order", fmt.Sprintf(`{"activity_ids":[%q],"revision":%d}`, stop.ID, view[0].Revision), 404)

	owner.call("DELETE", member, "", 204)
	editor.call("GET", base+"/places", "", 404)
	editor.call("GET", base+"/days", "", 404)
	editor.call("POST", day+"/activities", `{"name":"Lunch"}`, 404)
	if got := decodeData[[]domain.Trip](t, editor.call("GET", "/api/v1/trips", "", 200)); len(got) != 1 || got[0].ID != other.ID {
		t.Fatal(got)
	}
}

func TestSharedItineraryConflicts(t *testing.T) {
	db, owner, editor, id := sharedItinerary(t)
	days := func() []domain.Day {
		return decodeData[[]domain.Day](t, owner.call("GET", "/api/v1/trips/"+id+"/days", "", 200))
	}
	day := "/api/v1/days/" + days()[0].ID
	first := decodeData[domain.Activity](t, owner.call("POST", day+"/activities", `{"name":"Lunch"}`, 201))
	second := decodeData[domain.Activity](t, editor.call("POST", day+"/activities", `{"name":"Walk"}`, 201))
	path := "/api/v1/activities/" + first.ID
	for _, c := range []client{owner, editor} {
		c.call("PATCH", path, `{"name":"Stale"}`, 409)
		c.call("DELETE", path, "", 409)
		c.call("PUT", day+"/order", fmt.Sprintf(`{"activity_ids":[%q,%q]}`, second.ID, first.ID), 409)
	}

	// The two travelers race updates read from the very same activity version.
	const n = 20
	var wg sync.WaitGroup
	start := make(chan struct{})
	results := make(chan int, n)
	for i := range n {
		wg.Go(func() {
			body := fmt.Sprintf(`{"revision":%d,"notes":"Update %d"}`, first.Revision, i)
			r := httptest.NewRequest("PATCH", path, strings.NewReader(body))
			c := []client{owner, editor}[i%2]
			r.Header.Set("Authorization", "Bearer "+c.token)
			r.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			<-start
			c.handler.ServeHTTP(rec, r)
			results <- rec.Code
		})
	}
	close(start)
	wg.Wait()
	close(results)
	counts := map[int]int{}
	for status := range results {
		counts[status]++
	}
	var version int64
	if err := db.Pool.QueryRow(t.Context(), "SELECT revision FROM activities WHERE id=$1", first.ID).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if counts[200] != 1 || counts[409] != n-1 || version != first.Revision+1 {
		t.Fatal(counts, version)
	}
	t.Logf("writers=%d saved=%d conflicts=%d committed_changes=%d", n, counts[200], counts[409], version-first.Revision)
	editor.call("DELETE", fmt.Sprintf("%s?revision=%d", path, first.Revision), "", 409)
	editor.call("DELETE", path+"?revision=invalid", "", 400)

	// A different activity can still be edited from the original snapshot.
	editor.call("PATCH", "/api/v1/activities/"+second.ID, fmt.Sprintf(`{"revision":%d,"name":"Hike"}`, second.Revision), 200)
	before := days()[0]
	editor.call("PUT", day+"/order", fmt.Sprintf(`{"activity_ids":[%q,%q],"revision":%d}`, second.ID, first.ID, before.Revision), 200)
	owner.call("PUT", day+"/order", fmt.Sprintf(`{"activity_ids":[%q,%q],"revision":%d}`, first.ID, second.ID, before.Revision), 409)
	after := days()
	if after[0].Revision <= before.Revision || after[0].Activities[0].Name != "Hike" || after[0].Activities[1].ID != first.ID {
		t.Fatal(after)
	}
	moved := decodeData[domain.Activity](t, editor.call("PATCH", path, fmt.Sprintf(`{"revision":%d,"day_id":%q}`, after[0].Activities[1].Revision, after[1].ID), 200))
	movedDays := days()
	if movedDays[0].Revision <= after[0].Revision || movedDays[1].Revision <= after[1].Revision || moved.DayID != after[1].ID {
		t.Fatal(movedDays)
	}
	editor.call("DELETE", fmt.Sprintf("%s?revision=%d", path, moved.Revision), "", 204)
	if len(days()[1].Activities) != 0 {
		t.Fatal("deleted visit still in the itinerary")
	}
}

func TestSharedItineraryRevokedWhileWaiting(t *testing.T) {
	db, _, editor, trip := sharedItinerary(t)
	ctx := t.Context()
	tx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	// Reproduce a membership deletion that holds the parent lock, still
	// invisible to the editor at the start of the concurrent edit.
	if _, err := tx.Exec(ctx, "DELETE FROM trip_members WHERE trip_id=$1", trip); err != nil {
		t.Fatal(err)
	}
	result := make(chan int, 1)
	go func() {
		r := httptest.NewRequest("POST", "/api/v1/trips/"+trip+"/places", strings.NewReader(`{"provider_place_id":"museum"}`))
		r.Header.Set("Authorization", "Bearer "+editor.token)
		r.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		editor.handler.ServeHTTP(rec, r)
		result <- rec.Code
	}()
	// Wait for PostgreSQL to confirm contention before releasing the lock.
	deadline := time.Now().Add(5 * time.Second)
	for {
		var blocked bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))`).Scan(&blocked); err != nil {
			t.Fatal(err)
		}
		if blocked {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("editor never waited for the parent lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if got := <-result; got != 404 {
		t.Fatalf("write after revocation returned %d", got)
	}
}
