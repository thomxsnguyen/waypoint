package banking

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"waypoint/internal/testdb"
)

func TestCursorReplayAndDisconnection(t *testing.T) {
	ctx := context.Background()
	pool := testdb.New(t)
	service, err := New(pool, "sandbox", "secret", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	var owner, trip string
	if err = pool.QueryRow(ctx, "INSERT INTO users(auth_provider_id) VALUES('a') RETURNING id").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "INSERT INTO trips(user_id,name,destination,start_date,end_date,timezone) VALUES($1,'Test','Tokyo','2026-12-01','2026-12-05','UTC') RETURNING id", owner).Scan(&trip); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("PLAID-SECRET") != "secret" {
			t.Error("missing credentials")
		}
		switch r.URL.Path {
		case "/item/public_token/exchange":
			fmt.Fprint(w, `{"access_token":"test-access","item_id":"item"}`)
		case "/accounts/get":
			fmt.Fprint(w, `{"accounts":[{"account_id":"card","subtype":"credit card"}]}`)
		case "/item/remove":
			fmt.Fprint(w, `{}`)
		case "/transactions/sync":
			var in struct{ Cursor string }
			json.NewDecoder(r.Body).Decode(&in)
			switch in.Cursor {
			case "":
				fmt.Fprint(w, `{"added":[{"account_id":"card","transaction_id":"dinner","name":"Dinner","date":"2026-12-02","amount":45,"iso_currency_code":"USD","personal_finance_category":{"primary":"FOOD_AND_DRINK"}}],"has_more":true,"next_cursor":"page2"}`)
			case "page2":
				fmt.Fprint(w, `{"added":[{"account_id":"card","transaction_id":"other","date":"2026-10-02","amount":2,"iso_currency_code":"USD"}],"next_cursor":"done"}`)
			default:
				fmt.Fprint(w, `{"modified":[{"account_id":"card","transaction_id":"dinner","date":"2026-12-02","amount":54,"iso_currency_code":"USD"}],"removed":[{"transaction_id":"other"}],"next_cursor":"done"}`)
			}
		default:
			t.Errorf("unexpected call %s", r.URL.Path)
			w.WriteHeader(500)
		}
	}))
	defer server.Close()
	service.baseURL = server.URL
	if err = service.Connect(ctx, owner, "public", "card"); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO bank_rules VALUES($1,'item')", trip); err != nil {
		t.Fatal(err)
	}
	for i, want := range []int{4500, 5400, 5400} {
		if _, err = pool.Exec(ctx, "UPDATE bank_items SET next_sync=now()"); err != nil {
			t.Fatal(err)
		}
		if ok, err := service.step(ctx); err != nil || !ok {
			t.Fatal(i, err)
		}
		var n, cents int
		if err = pool.QueryRow(ctx, "SELECT count(*),coalesce(sum(cents),0) FROM bank_charges WHERE trip_id=$1", trip).Scan(&n, &cents); err != nil || n != 1 || cents != want {
			t.Fatal(i, n, cents, err)
		}
	}
	if err = service.Disconnect(ctx, owner); err != nil {
		t.Fatal(err)
	}
	var n int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM bank_charges WHERE trip_id=$1", trip).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
}
