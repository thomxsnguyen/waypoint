package httpapi

import (
	"context"
	"fmt"
	"testing"
	"waypoint/internal/banking"
	"waypoint/internal/domain"
	"waypoint/internal/store"
)

func TestBankAssignmentAndManualMatch(t *testing.T) {
	pool := database(t)
	api := &API{Store: &store.Store{Pool: pool}, Auth: testAuth{}, Bank: &banking.Service{}}
	h := api.Router()
	a := client{t, h, "user-a"}
	b := client{t, h, "user-b"}
	ctx := context.Background()
	trip := decodeData[domain.Trip](t, a.call("POST", "/api/v1/trips", tripBody, 201))
	other := decodeData[domain.Trip](t, b.call("POST", "/api/v1/trips", tripBody, 201))
	path := "/api/v1/trips/" + trip.ID
	owner, err := api.Store.User(ctx, "user-a")
	if err != nil {
		t.Fatal(err)
	}
	_, err = pool.Exec(ctx, "INSERT INTO bank_items(user_id,item_id,account_id,token) VALUES($1,'item','account','x')", owner)
	if err != nil {
		t.Fatal(err)
	}
	var id string
	err = pool.QueryRow(ctx, "INSERT INTO bank_charges(user_id,item_id,provider_id,merchant,purchased,cents,currency,pending,category) VALUES($1,'item','txn','Dinner',CURRENT_DATE,4500,'USD',false,'FOOD') RETURNING id", owner).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	a.call("PUT", path+"/organizer", `{"revision":0,"budget":150000,"expenses":[{"name":"Dinner","category":"Food","cents":4500}],"destinations":[],"packing":[],"reservations":[]}`, 200)
	body := fmt.Sprintf(`{"action":"assign","charge":"%s","manualIndex":0,"revision":1}`, id)
	b.call("GET", path+"/bank", "", 404)
	b.call("POST", "/api/v1/trips/"+other.ID+"/bank", body, 409)
	a.call("POST", path+"/bank", body, 204)
	a.call("POST", path+"/bank", body, 409)
	v := decodeData[bankView](t, a.call("GET", path+"/bank", "", 200))
	if len(v.Charges) != 1 || !v.Charges[0].Assigned {
		t.Fatal(v)
	}
	o := decodeData[domain.Organizer](t, a.call("GET", path+"/organizer", "", 200))
	if o.Revision != 2 || len(o.Expenses) != 0 {
		t.Fatal(o)
	}
	a.call("POST", path+"/bank", fmt.Sprintf(`{"action":"exclude","charge":"%s"}`, id), 204)
	v = decodeData[bankView](t, a.call("GET", path+"/bank", "", 200))
	if len(v.Charges) != 1 || !v.Charges[0].Dismissed || v.Charges[0].Assigned {
		t.Fatal(v)
	}
	restore := fmt.Sprintf(`{"action":"restore","charge":"%s"}`, id)
	b.call("POST", "/api/v1/trips/"+other.ID+"/bank", restore, 409)
	a.call("POST", path+"/bank", restore, 204)
	v = decodeData[bankView](t, a.call("GET", path+"/bank", "", 200))
	if len(v.Charges) != 1 || v.Charges[0].Dismissed || v.Charges[0].Assigned {
		t.Fatal(v)
	}
}
