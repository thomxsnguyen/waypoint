package httpapi

import (
	"errors"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"net/http"
	"time"
	"waypoint/internal/domain"
)

type bankCharge struct {
	Dismissed   bool   `json:"dismissed"`
	Category    string `json:"category"`
	Location    string `json:"location"`
	Channel     string `json:"channel"`
	Description string `json:"description"`
	ID          string `json:"id"`
	Merchant    string `json:"merchant"`
	Date        string `json:"date"`
	Cents       int64  `json:"cents"`
	Currency    string `json:"currency"`
	Pending     bool   `json:"pending"`
	Assigned    bool   `json:"assigned"`
}
type bankView struct {
	Enabled   bool         `json:"enabled"`
	Connected bool         `json:"connected"`
	Auto      bool         `json:"auto"`
	SyncError bool         `json:"sync_error"`
	LastSync  *time.Time   `json:"last_sync"`
	Charges   []bankCharge `json:"charges"`
}

func (a *API) bank(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	owner := user(r)
	trip := r.PathValue("trip")
	if _, err := a.Store.Trip(ctx, owner, trip); err != nil {
		return err
	}
	pool := a.Store.Pool
	if r.Method == "GET" {
		v := bankView{Enabled: a.Bank != nil, Charges: []bankCharge{}}
		err := pool.QueryRow(ctx, `SELECT true,last_sync,sync_error,EXISTS(SELECT 1 FROM bank_rules WHERE trip_id=$2 AND item_id=b.item_id)
    FROM bank_items b WHERE user_id=$1`, owner, trip).Scan(&v.Connected, &v.LastSync, &v.SyncError, &v.Auto)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		rows, err := pool.Query(ctx, `SELECT id::text,merchant,purchased::text,cents,currency,pending,trip_id IS NOT NULL,category,location,channel,description,excluded FROM bank_charges c
   WHERE user_id=$1 AND (trip_id=$2 OR (trip_id IS NULL AND EXISTS(SELECT 1 FROM bank_items b WHERE b.item_id=c.item_id)))
   ORDER BY purchased DESC,id`, owner, trip)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c bankCharge
			if err = rows.Scan(&c.ID, &c.Merchant, &c.Date, &c.Cents, &c.Currency, &c.Pending, &c.Assigned, &c.Category, &c.Location, &c.Channel, &c.Description, &c.Dismissed); err != nil {
				return err
			}
			v.Charges = append(v.Charges, c)
		}
		if err = rows.Err(); err != nil {
			return err
		}
		write(w, 200, v)
		return nil
	}
	if a.Bank == nil {
		return domain.Invalid("Configure Plaid Sandbox to use bank sync.")
	}
	var in struct {
		Action, PublicToken, Account, Charge string
		Enabled                              bool
		ManualIndex                          *int
		Revision                             int64
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	switch in.Action {
	case "link":
		token, err := a.Bank.Link(ctx, owner)
		if err != nil {
			return err
		}
		write(w, 200, token)
		return nil
	case "connect":
		if in.PublicToken == "" || in.Account == "" {
			return domain.Invalid("Select one Sandbox credit card.")
		}
		if err := a.Bank.Connect(ctx, owner, in.PublicToken, in.Account); err != nil {
			return err
		}
	case "disconnect":
		if err := a.Bank.Disconnect(ctx, owner); err != nil {
			return err
		}
	case "sample":
		if err := a.Bank.Sample(ctx, owner); err != nil {
			return err
		}
	case "rule":
		if in.Enabled {
			tag, err := pool.Exec(ctx, `INSERT INTO bank_rules(trip_id,item_id) SELECT $1,item_id FROM bank_items WHERE user_id=$2 ON CONFLICT(trip_id) DO UPDATE SET item_id=excluded.item_id`, trip, owner)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return domain.Conflict("Connect a card first.")
			}
		} else if _, err := pool.Exec(ctx, "DELETE FROM bank_rules WHERE trip_id=$1", trip); err != nil {
			return err
		}
	case "restore":
		tag, err := pool.Exec(ctx, `UPDATE bank_charges c SET excluded=false WHERE id=$1 AND user_id=$2 AND trip_id IS NULL AND excluded AND EXISTS(SELECT 1 FROM bank_items b WHERE b.item_id=c.item_id)`, in.Charge, owner)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return domain.Conflict("Purchase unavailable. Refresh the Organizer.")
		}
	case "assign", "exclude":
		if _, err := uuid.Parse(in.Charge); err != nil {
			return domain.Invalid("Choose a transaction.")
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		var cents int64
		if in.Action == "assign" {
			err = tx.QueryRow(ctx, `UPDATE bank_charges c SET trip_id=$2,excluded=false WHERE id=$1 AND user_id=$3 AND trip_id IS NULL AND NOT pending AND currency='USD' AND EXISTS(SELECT 1 FROM bank_items b WHERE b.item_id=c.item_id) RETURNING cents`, in.Charge, trip, owner).Scan(&cents)
		} else {
			err = tx.QueryRow(ctx, `UPDATE bank_charges SET trip_id=NULL,excluded=true WHERE id=$1 AND user_id=$3 AND (trip_id IS NULL OR trip_id=$2) RETURNING cents`, in.Charge, trip, owner).Scan(&cents)
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.Conflict("Transaction unavailable. Refresh the Organizer.")
		}
		if err != nil {
			return err
		}
		if in.ManualIndex != nil && in.Action == "assign" {
			i := *in.ManualIndex
			if i < 0 {
				return domain.Invalid("Invalid expense.")
			}
			tag, err := tx.Exec(ctx, `UPDATE trips SET organizer=jsonb_set(organizer,'{expenses}',(organizer->'expenses')-$3::int),organizer_revision=organizer_revision+1
    WHERE id=$1 AND user_id=$2 AND organizer_revision=$4 AND (organizer->'expenses'->$3::int->>'cents')::bigint=$5`, trip, owner, i, in.Revision, cents)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return domain.Conflict("The manual expense changed. Refresh and try again.")
			}
		}
		if err = tx.Commit(ctx); err != nil {
			return err
		}
	default:
		return domain.Invalid("Unknown bank action.")
	}
	write(w, 204, nil)
	return nil
}
