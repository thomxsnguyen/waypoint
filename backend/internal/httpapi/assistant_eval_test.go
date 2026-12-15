package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

// Each case starts from the same three-day Tokyo trip. These are read/preview
// requests. Every itinerary revision and the complete organizer must survive.
func TestAssistantMatrix(t *testing.T) {
	api := &API{Store: &store.Store{Pool: database(t)}, Auth: testAuth{}, Places: testPlaces{}}
	c := client{t, api.Router(), "user-a"}
	trip := decodeData[domain.Trip](t, c.call("POST", "/api/v1/trips", tripBody, 201))
	base := "/api/v1/trips/" + trip.ID
	days := func() []domain.Day { return decodeData[[]domain.Day](t, c.call("GET", base+"/days", "", 200)) }
	organizer := func() domain.Organizer {
		return decodeData[domain.Organizer](t, c.call("GET", base+"/organizer", "", 200))
	}
	day := days()[0]
	names := []string{"Breakfast", "Museum", "Lunch", "Garden", "Dinner"}
	ids := []string{}
	for i, name := range names {
		data := fmt.Sprintf(`{"name":%q,"start_time":"%02d:00","duration_minutes":30,"notes":""}`, name, 8+2*i)
		act := decodeData[domain.Activity](t, c.call("POST", "/api/v1/days/"+day.ID+"/activities", data, 201))
		ids = append(ids, act.ID)
	}
	original, commitments := days(), organizer()
	check := func(message, action string, stop int, start, contains string, previous int) {
		t.Run(message, func(t *testing.T) {
			isolated := &API{Store: api.Store, Auth: testAuth{}, Places: testPlaces{}}
			runner := client{t, isolated.Router(), c.token}
			history := []string{}
			prev := ""
			if previous > 0 {
				prev = ids[previous-1]
				history = []string{"You: When is " + names[previous-1] + "?", "Waypoint: " + names[previous-1]}
			}
			raw, _ := json.Marshal(map[string]any{"message": message, "ids": ids, "names": names, "previous": prev, "history": history})
			reply := decodeData[assistantIntent](t, runner.call("POST", base+"/days/"+day.ID+"/assistant", string(raw), 200))
			if reply.Action != action || reply.Stop != stop || reply.Start != start || reply.Minutes != 0 || !strings.Contains(reply.Reply, contains) {
				t.Errorf("unexpected response: %+v", reply)
			}
			if !reflect.DeepEqual(original, decodeData[[]domain.Day](t, runner.call("GET", base+"/days", "", 200))) || !reflect.DeepEqual(commitments, decodeData[domain.Organizer](t, runner.call("GET", base+"/organizer", "", 200))) {
				t.Fatal("unapproved state change")
			}
		})
	}
	for i, name := range names {
		for _, verb := range []string{"Move", "Set", "Shift", "Please reschedule", "Could you change"} {
			for _, clock := range []struct{ input, want string }{{"11:15 am", "11:15"}, {"3:15 PM", "15:15"}, {"20:30", "20:30"}} {
				check(verb+" "+name+" to "+clock.input, "edit", i+1, clock.want, "", 0)
			}
		}
		for _, q := range []string{"When is ", "What time is ", "When's the "} {
			check(q+name+"?", "schedule", i+1, "", "", 0)
		}
		check("Move it to 9:15 pm", "edit", i+1, "21:15", "", i+1)
		check("Delete the "+name, "reply", 0, "", "choose Remove", 0)
		check("Move "+name+" to tomorrow", "reply", 0, "", "Itinerary day", 0)
	}
	check("Move dinner to 7.", "edit", 5, "19:00", "", 0)
	check("Move museum to 7", "reply", 0, "", "AM or PM", 0)
	check("When is the aquarium?", "reply", 0, "", "Which stop", 0)
	check("Move it to 19:00", "reply", 0, "", "Which stop", 0)
	check("Move dinner to 16:00", "reply", 0, "", "matches", 0)
	check("Show my schedule", "reply", 0, "", "Dinner", 0)
	check("Make day 2 less busy.", "reply", 0, "", "select Day 2", 0)
	check("Undo the last change.", "reply", 0, "", "Undo timing edit", 0)
}

func TestIncompleteGeneration(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"done":true,"done_reason":"length","response":"{}"}`)
	}))
	defer server.Close()
	api := API{ModelURL: server.URL, ModelName: "fixture"}
	if _, err := api.generateText(t.Context(), "test", nil); err == nil {
		t.Fatal("truncation accepted")
	}
}

func TestAccompanyingFriends(t *testing.T) {
	turn := plannerChat(t)(plannerTurn{}, "Going to Vegas with 5 friends this weekend.")
	if turn.Brief.Travelers != 6 || turn.Brief.Companion != "Friends" {
		t.Fatalf("%+v", turn)
	}
}
