package banking

import (
	"context"
	"errors"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type charge struct {
	Location struct{ Address, City, Region, Country string }
	Channel  string `json:"payment_channel"`
	ID       string `json:"transaction_id"`
	Account  string `json:"account_id"`
	Name     string
	Merchant string `json:"merchant_name"`
	Date     string
	Amount   float64
	Currency string `json:"iso_currency_code"`
	Pending  bool
	Category struct{ Primary string } `json:"personal_finance_category"`
}
type page struct {
	Added, Modified []charge
	Removed         []struct {
		ID string `json:"transaction_id"`
	}
	Cursor string `json:"next_cursor"`
	More   bool   `json:"has_more"`
}

func (s *Service) sync(ctx context.Context, tx pgx.Tx, owner, item, account, token, cursor string, backfill bool) error {
	for {
		var p page
		err := s.call(ctx, "/transactions/sync", map[string]any{"access_token": token, "cursor": cursor, "count": 500}, &p)
		if err != nil {
			return err
		}
		for _, c := range append(p.Added, p.Modified...) {
			if c.Account != account {
				continue
			}
			if c.Merchant == "" {
				c.Merchant = c.Name
			}
			var parts []string
			for _, part := range []string{c.Location.Address, c.Location.City, c.Location.Region, c.Location.Country} {
				if part != "" {
					parts = append(parts, part)
				}
			}
			var alreadyStored bool
			if backfill {
				if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM bank_charges WHERE item_id=$1 AND provider_id=$2)", item, c.ID).Scan(&alreadyStored); err != nil {
					return err
				}
			}
			_, err = tx.Exec(ctx, `INSERT INTO bank_charges(user_id,item_id,provider_id,merchant,purchased,cents,currency,pending,category,location,channel,description)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT(item_id,provider_id) DO UPDATE SET merchant=excluded.merchant,purchased=excluded.purchased,cents=excluded.cents,
    currency=excluded.currency,pending=excluded.pending,category=excluded.category,location=excluded.location,channel=excluded.channel,description=excluded.description`, owner, item, c.ID, c.Merchant, c.Date, int64(math.Round(c.Amount*100)), c.Currency, c.Pending, c.Category.Primary, strings.Join(parts, ", "), c.Channel, c.Name)
			if err != nil {
				return err
			}
			if alreadyStored {
				continue
			}
			// Apply only an unambiguous rule for the transaction's date and account.
			_, err = tx.Exec(ctx, `WITH matching AS (
    SELECT t.id FROM trips t JOIN bank_rules r ON r.trip_id=t.id
    WHERE r.item_id=$1 AND t.user_id=$2 AND $3::date BETWEEN t.start_date AND t.end_date)
    UPDATE bank_charges SET trip_id=(SELECT id FROM matching LIMIT 1)
    WHERE item_id=$1 AND provider_id=$4 AND (SELECT count(*) FROM matching)=1
    AND trip_id IS NULL AND NOT excluded AND NOT pending AND cents>0 AND currency='USD'
    AND category NOT IN ('','TRANSFER_IN','TRANSFER_OUT','LOAN_PAYMENTS','INCOME')`, item, owner, c.Date, c.ID)
			if err != nil {
				return err
			}
		}
		for _, c := range p.Removed {
			if _, err = tx.Exec(ctx, "DELETE FROM bank_charges WHERE item_id=$1 AND provider_id=$2", item, c.ID); err != nil {
				return err
			}
		}
		if !p.More {
			_, err = tx.Exec(ctx, "UPDATE bank_items SET cursor=$2,backfill_details=false,last_sync=now(),sync_error=false,next_sync=now()+interval '1 minute' WHERE item_id=$1", item, p.Cursor)
			return err
		}
		if p.Cursor == cursor {
			return errors.New("Sandbox cursor did not advance")
		}
		cursor = p.Cursor
	}
}

// step locks one due Item. A failed page rolls back the entire batch and retains the old cursor.
func (s *Service) step(ctx context.Context) (bool, error) {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	var backfill bool
	var owner, item, account, cursor string
	var sealed []byte
	err = tx.QueryRow(ctx, "SELECT user_id::text,item_id,account_id,cursor,token,backfill_details FROM bank_items WHERE next_sync<=now() ORDER BY next_sync LIMIT 1 FOR UPDATE SKIP LOCKED").Scan(&owner, &item, &account, &cursor, &sealed, &backfill)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	batch, err := tx.Begin(ctx)
	if err != nil {
		return false, err
	}
	token, err := s.vault.Open(nil, nil, sealed, []byte(owner))
	if err == nil {
		err = s.sync(ctx, batch, owner, item, account, string(token), cursor, backfill)
	}
	if err != nil {
		if err = batch.Rollback(ctx); err != nil {
			return false, err
		}
		_, err = tx.Exec(ctx, "UPDATE bank_items SET sync_error=true,next_sync=now()+interval '1 minute' WHERE item_id=$1", item)
	} else {
		err = batch.Commit(ctx)
	}
	if err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}
func (s *Service) Run(ctx context.Context) {
	tick := time.NewTicker(5 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		for ctx.Err() == nil {
			work, cancel := context.WithTimeout(ctx, 45*time.Second)
			again, _ := s.step(work)
			cancel()
			if !again {
				break
			}
		}
	}
}
func (s *Service) Disconnect(ctx context.Context, owner string) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var item string
	var sealed []byte
	err = tx.QueryRow(ctx, "SELECT item_id,token FROM bank_items WHERE user_id=$1 FOR UPDATE", owner).Scan(&item, &sealed)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	raw, err := s.vault.Open(nil, nil, sealed, []byte(owner))
	if err != nil {
		return err
	}
	if err = s.remove(ctx, string(raw)); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "DELETE FROM bank_charges WHERE item_id=$1 AND trip_id IS NULL", item); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "DELETE FROM bank_items WHERE item_id=$1", item); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
