package jobs

import (
	"context"
	"errors"
	"fmt"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"time"
	"waypoint/internal/domain"
)

type Runner struct {
	DB    *pgxpool.Pool
	Queue *sqs.Client
	URL   string
	Work  Work
}

// A queued database row is also the durable outbox. Reconcile even messages lost to a DLQ.
func (r Runner) dispatch(ctx context.Context) error {
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, "SELECT id FROM trip_jobs WHERE status='queued' AND dispatch_after<=now() ORDER BY dispatch_after LIMIT 1 FOR UPDATE SKIP LOCKED").Scan(&id)
	if err != nil {
		return err
	}
	_, err = r.Queue.SendMessage(ctx, &sqs.SendMessageInput{QueueUrl: &r.URL, MessageBody: &id})
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "UPDATE trip_jobs SET dispatch_after=now()+interval '10 minutes' WHERE id=$1", id)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (r Runner) Process(ctx context.Context, id string) error {
	if _, err := uuid.Parse(id); err != nil {
		return fmt.Errorf("invalid job ID")
	}
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	started := time.Now()
	var created time.Time
	var trip, status string
	var in Request
	var attempts int
	err = tx.QueryRow(ctx, "SELECT trip_id,input,status,attempts,created_at FROM trip_jobs WHERE id=$1 FOR UPDATE", id).Scan(&trip, &in, &status, &attempts, &created)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if status != "queued" {
		slog.Info("job already settled", "job_id", id, "status", status)
		return nil
	}
	work, err := tx.Begin(ctx)
	if err != nil {
		return err
	}
	workCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	detail, workErr := r.Work.execute(workCtx, work, trip, in)
	cancel()
	status = "completed"
	if workErr != nil {
		if err = work.Rollback(ctx); err != nil {
			return err
		}
		var de *domain.Error
		switch {
		case errors.As(workErr, &de) && de.Status < 500 && de.Status != 429:
			status = "failed"
			detail = de.Message
		case attempts >= 4:
			status = "failed"
			detail = "Could not complete after five attempts."
		default:
			status = "queued"
			detail = "Retrying after a temporary failure."
		}
	} else if err = work.Commit(ctx); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "UPDATE trip_jobs SET status=$2,detail=$3,attempts=attempts+1 WHERE id=$1", id, status, detail)
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	slog.Info("job outcome", "job_id", id, "kind", in.Kind, "status", status, "attempt", attempts+1, "handling_ms", time.Since(started).Milliseconds(), "job_age_ms", time.Since(created).Milliseconds())
	if status == "queued" {
		return fmt.Errorf("job retry scheduled")
	}
	return nil
}
func (r Runner) Run(ctx context.Context) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		for ctx.Err() == nil {
			call, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := r.dispatch(call)
			cancel()
			if err != nil {
				if !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
					slog.Error("queue dispatch failed", "error", err)
				}
				pause(ctx)
			}
		}
	}()
	defer func() { <-done }()
	for ctx.Err() == nil {
		out, err := r.Queue.ReceiveMessage(ctx, &sqs.ReceiveMessageInput{QueueUrl: &r.URL, WaitTimeSeconds: 10, VisibilityTimeout: 90, MaxNumberOfMessages: 1})
		if err != nil {
			if ctx.Err() == nil {
				slog.Error("queue receive failed", "error", err)
				pause(ctx)
			}
			continue
		}
		for _, msg := range out.Messages {
			call, cancel := context.WithTimeout(ctx, 60*time.Second)
			err = r.Process(call, aws.ToString(msg.Body))
			cancel()
			if err == nil {
				_, err = r.Queue.DeleteMessage(ctx, &sqs.DeleteMessageInput{QueueUrl: &r.URL, ReceiptHandle: msg.ReceiptHandle})
			}
			if err != nil {
				slog.Warn("job delivery failed", "error", err)
			}
		}
	}
}
func pause(ctx context.Context) {
	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
	}
}
