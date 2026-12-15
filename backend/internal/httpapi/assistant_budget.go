package httpapi

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
)

var budgetQuestion = regexp.MustCompile(`(?i)^(?:what(?:['’]s| is| was)|(?:please )?(?:show me|remind me of)) (?:my |our |the )?(?:total |trip )*budget(?: again)?[.!?]*$`)

func isBudgetQuestion(message string) bool {
	return budgetQuestion.MatchString(strings.TrimSpace(message))
}

// Resolve on each request, so edits in Organizer supersede the initial
// description and any amount mentioned earlier in the conversation.
func (a *API) replyBudget(w http.ResponseWriter, r *http.Request) error {
	o, err := a.Store.Organizer(r.Context(), user(r), r.PathValue("trip"))
	if err != nil {
		return err
	}
	reply := "This trip has no budget set. You can set one in Organizer."
	if o.Budget > 0 {
		reply = fmt.Sprintf("Your total trip budget is $%d.%02d USD in Organizer.", o.Budget/100, o.Budget%100)
	}
	// Keep the private Organizer response out of subsequent model prompts.
	write(w, http.StatusOK, map[string]any{"action": "reply", "reply": reply, "private": true})
	return nil
}
