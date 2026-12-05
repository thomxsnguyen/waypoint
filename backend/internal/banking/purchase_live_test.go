package banking

import (
	"context"
	"encoding/base64"
	"errors"
	"github.com/jackc/pgx/v5"
	"os"
	"testing"
	"time"
	"waypoint/internal/testdb"
)

// Run explicitly with Sandbox credentials and an isolated test database.
func TestLiveSandboxPurchaseDuringTrip(t *testing.T) {
	if os.Getenv("WAYPOINT_LIVE_BANK") != "1" {
		t.Skip("opt-in Plaid Sandbox check")
	}
	ctx := context.Background()
	pool := testdb.New(t)
	s, err := New(pool, os.Getenv("PLAID_CLIENT_ID"), os.Getenv("PLAID_SANDBOX_SECRET"), base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	var pub struct {
		Public string `json:"public_token"`
	}
	if err = s.call(ctx, "/sandbox/public_token/create", map[string]any{"institution_id": "ins_109508", "initial_products": []string{"transactions"}}, &pub); err != nil {
		t.Fatal(err)
	}
	var item struct {
		Access string `json:"access_token"`
		ID     string `json:"item_id"`
	}
	if err = s.call(ctx, "/item/public_token/exchange", map[string]string{"public_token": pub.Public}, &item); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := s.remove(ctx, item.Access); err != nil {
			t.Error(err)
		}
	})
	var accounts struct {
		Accounts []struct {
			ID      string `json:"account_id"`
			Subtype string
		}
	}
	if err = s.call(ctx, "/accounts/get", map[string]string{"access_token": item.Access}, &accounts); err != nil {
		t.Fatal(err)
	}
	var card string
	for _, a := range accounts.Accounts {
		if a.Subtype == "credit card" {
			card = a.ID
			break
		}
	}
	if card == "" {
		t.Fatal("test institution returned no credit card")
	}
	var owner, trip string
	if err = pool.QueryRow(ctx, "INSERT INTO users(auth_provider_id) VALUES('sandbox-traveler') RETURNING id").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `INSERT INTO trips(user_id,name,destination,start_date,end_date,timezone) VALUES($1,'Purchase simulation','Tokyo',CURRENT_DATE-1,CURRENT_DATE+1,'UTC') RETURNING id`, owner).Scan(&trip); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `UPDATE trips SET organizer=jsonb_set(organizer,'{budget}','100000') WHERE id=$1`, trip); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO bank_items(user_id,item_id,account_id,token) VALUES($1,$2,$3,$4)`, owner, item.ID, card, s.vault.Seal(nil, nil, []byte(item.Access), []byte(owner))); err != nil {
		t.Fatal(err)
	}
	// Drain initial history before enabling the trip rule and creating the purchase.
	for deadline := time.Now().Add(60 * time.Second); ; time.Sleep(2 * time.Second) {
		if _, err = pool.Exec(ctx, "UPDATE bank_items SET next_sync=now()"); err != nil {
			t.Fatal(err)
		}
		if _, err = s.step(ctx); err != nil {
			t.Fatal(err)
		}
		var ready bool
		if err = pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM bank_charges)").Scan(&ready); err != nil {
			t.Fatal(err)
		}
		if ready {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("initial history unavailable")
		}
	}
	if _, err = pool.Exec(ctx, "INSERT INTO bank_rules VALUES($1,$2)", trip, item.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.Sample(ctx, owner); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(90 * time.Second); time.Now().Before(deadline); time.Sleep(3 * time.Second) {
		if _, err = pool.Exec(ctx, "UPDATE bank_items SET next_sync=now()"); err != nil {
			t.Fatal(err)
		}
		if _, err = s.step(ctx); err != nil {
			t.Fatal(err)
		}
		var assigned bool
		var cents, remaining int
		var category string
		err = pool.QueryRow(ctx, `SELECT c.trip_id IS NOT DISTINCT FROM t.id,c.cents,c.category,(t.organizer->>'budget')::int-(SELECT COALESCE(sum(cents),0) FROM bank_charges WHERE trip_id=t.id AND NOT pending AND currency='USD') FROM bank_charges c CROSS JOIN trips t WHERE t.id=$1 AND c.item_id=$2 AND c.description ILIKE '%Waypoint test dinner%'`, trip, item.ID).Scan(&assigned, &cents, &category, &remaining)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("purchase cents=%d category=%q auto-assigned=%t remaining cents=%d", cents, category, assigned, remaining)
		if cents != 4500 || !assigned || remaining != 95500 {
			t.Fatal("expected an automatically assigned $45 purchase")
		}
		return
	}
	t.Fatal("purchase did not arrive before timeout")
}
