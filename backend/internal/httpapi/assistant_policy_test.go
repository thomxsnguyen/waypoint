package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestLocalGenerationOptions(t *testing.T) {
	for _, model := range []string{"qwen3.5:9b", "qwen2.5:1.5b"} {
		t.Run(model, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var in struct {
					Model   string
					Think   *bool
					Stream  bool
					Options map[string]int
					Format  json.RawMessage
				}
				if r.URL.Path != "/api/generate" || json.NewDecoder(r.Body).Decode(&in) != nil || in.Stream || in.Model != model || len(in.Format) == 0 {
					t.Error("incorrect generation request")
				}
				if (in.Think != nil) != (model == "qwen3.5:9b") || in.Think != nil && *in.Think {
					t.Error("wrong thinking setting")
				}
				if !reflect.DeepEqual(in.Options, map[string]int{"temperature": 0, "num_ctx": 4096, "num_predict": 256, "num_thread": 4}) {
					t.Errorf("unexpected structured settings: %v", in.Options)
				}
				fmt.Fprint(w, `{"done":true,"done_reason":"stop","response":"{}"}`)
			}))
			defer srv.Close()
			api := API{ModelURL: srv.URL, ModelName: model}
			if _, err := api.generateText(t.Context(), "test", json.RawMessage(`{"type":"object"}`)); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestUnconfirmedWritesAndAmbiguity(t *testing.T) {
	for _, message := range []string{"I've moved your dinner.", "We changed your trip.", "Your flight has been booked.", "Done! I rearranged your day."} {
		if !claimedWrite.MatchString(message) {
			t.Errorf("accepted a completion claim: %s", message)
		}
	}
	for _, message := range []string{"Move Lunch to 9 PM", "Move it to 16:00", "When is lunch?"} {
		got, ok := namedRequest(message, []string{"Lunch", "Lunch"}, 0)
		if !ok || got.Action != "reply" || got.Stop != 0 {
			t.Errorf("guessed a stop: %+v", got)
		}
	}
	for _, message := range []string{
		"Replace the museum with a cafe, move dinner to 8, and make the rest of the afternoon less busy.",
		"Remove all activities before 10am and reorganize the remaining activities to minimize travel time.",
		"Add another day, move the shopping activities there, and recalculate the budget.",
	} {
		if !strings.Contains(dayGuidance(message, "", nil), "one change") {
			t.Error(message)
		}
	}
}

func TestMealTimeNotation(t *testing.T) {
	for message, want := range map[string]string{
		"Move dinner to 7:30.": "19:30", "Move dinner to 07:30": "07:30", "Move dinner to 7:30 am": "07:30",
		"Move breakfast to 8:45": "08:45", "Move dinner to 7:80": "", "Move museum to 7:30": "",
	} {
		got, ok := namedRequest(message, []string{"Dinner", "Breakfast", "Museum"}, 0)
		if !ok || got.Start != want || (want == "" && got.Action != "reply") {
			t.Errorf("%s: %+v", message, got)
		}
	}
}
