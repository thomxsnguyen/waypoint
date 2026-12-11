package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"waypoint/internal/domain"
)

func (a *API) tripChat(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Messages []string `json:"messages"`
		Today    string   `json:"today"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	today, err := time.Parse("2006-01-02", in.Today)
	if err != nil || len(in.Messages) == 0 || len(in.Messages) > 9 {
		return domain.Invalid("Send a short chat message.")
	}
	for _, m := range in.Messages {
		if len(m) > 3000 {
			return domain.Invalid("Please shorten your message.")
		}
	}
	if a.ModelURL == "" || a.ModelName == "" {
		return domain.Invalid("The trip assistant is offline.")
	}
	if !a.allow(r.Context(), "trip-chat:"+user(r), 1, 8) {
		return &domain.Error{Status: 429, Code: "RATE_LIMITED", Message: "Try again in a minute."}
	}
	offset := 6 - int(today.Weekday())
	if today.Weekday() == time.Sunday {
		offset = -1
	}
	sat := today.AddDate(0, 0, offset)
	sun := sat.AddDate(0, 0, 1)
	conversation, _ := json.Marshal(in.Messages)
	prompt := `You are Waypoint, a conversational travel planner. Read the conversation (alternating traveler, assistant, ending with traveler). Return JSON. When the traveler asks to plan a trip and names a destination, set action=create. If dates are missing, propose this weekend for their approval. Example: 'Plan Mammoth for me' means create a trip to Mammoth Lakes, California using the proposed weekend and America/Los_Angeles. Use explicit traveler dates when provided. Fill destination, date strings, and timezone. For create leave reply empty. Otherwise action=reply and answer the user naturally in one short sentence, asking only for missing details when planning. For reply leave other fields empty. Never claim changes have been saved. Mammoth in a California travel context usually means Mammoth Lakes, California. Today is ` + in.Today + `; this weekend is ` + sat.Format("2006-01-02") + ` through ` + sun.Format("2006-01-02") + `. Conversation: ` + string(conversation)
	raw, err := a.generateText(r.Context(), prompt, json.RawMessage(`{"type":"object","properties":{"action":{"type":"string","enum":["create","reply"]},"reply":{"type":"string"},"destination":{"type":"string"},"start_date":{"type":"string"},"end_date":{"type":"string"},"timezone":{"type":"string"}},"required":["action","reply","destination","start_date","end_date","timezone"],"additionalProperties":false}`))
	if err != nil {
		return err
	}
	var out struct {
		Action      string `json:"action"`
		Reply       string `json:"reply"`
		Destination string `json:"destination"`
		Start       string `json:"start_date"`
		End         string `json:"end_date"`
		Zone        string `json:"timezone"`
	}
	if json.Unmarshal([]byte(raw), &out) != nil {
		return domain.Invalid("Please rephrase your travel request.")
	}
	if out.Action == "create" {
		if strings.Contains(strings.ToLower(in.Messages[len(in.Messages)-1]), "this weekend") {
			out.Start = sat.Format("2006-01-02")
			out.End = sun.Format("2006-01-02")
		}
		_, e1 := time.Parse("2006-01-02", out.Start)
		_, e2 := time.Parse("2006-01-02", out.End)
		_, ez := time.LoadLocation(out.Zone)
		if out.Destination == "" || e1 != nil || e2 != nil || out.Start > out.End || out.Zone == "" || ez != nil {
			out.Action = "reply"
			out.Reply = "Which destination and travel dates should I use?"
		}
	} else if out.Action != "reply" || strings.TrimSpace(out.Reply) == "" {
		return domain.Invalid("Please rephrase your travel request.")
	}
	write(w, 200, out)
	return nil
}
