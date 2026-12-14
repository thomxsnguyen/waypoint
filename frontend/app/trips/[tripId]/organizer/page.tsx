"use client";
import { Suspense, useState, type ReactNode, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookingAddress, Icon, bookingSchedule } from "@/components/booking-ui";
import { FlightSummary } from "@/components/flight-itinerary";
import { PlanOpenDays } from "@/components/plan-open-days";
import { GmailImport } from "@/components/bookings";
import { AirbnbLogo } from "@/components/booking-logos";
import { BookingTimes, timingError } from "@/components/booking-times";
import { dateLabel } from "@/lib/dates";
import styles from "./organizer.module.css";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage, Modal } from "@/components/ui";
import { APIError, json, useAPI, useResource } from "@/lib/api";
import { kinds } from "@/lib/gmail";
import type { Organizer, Trip } from "@/lib/types";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
const value = (form: FormData, key: string) =>
  String(form.get(key) ?? "").trim();
function Field({
  label,
  type = "text",
  optional = false,
}: {
  label: string;
  type?: string;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      {optional && (
        <span className="optional" aria-hidden="true">
          {" "}
          (optional)
        </span>
      )}
      <input
        aria-label={label}
        name={label}
        type={type}
        maxLength={200}
        required={!optional}
      />
    </label>
  );
}
function ReservationFields({ trip }: { trip: Trip }) {
  const [kind, setKind] = useState(kinds[0]);
  return (
    <>
      <label>
        Type
        <select
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <Field label="Reservation name" />
      <Field label="Date" type="date" />
      <BookingTimes trip={trip} kind={kind} key={kind} />
      <Field label="Address" optional />
      <Field label="Confirmation reference" optional />
    </>
  );
}
function EntryForm({
  action,
  submit,
  children,
}: {
  action: string;
  submit: (form: FormData) => Promise<boolean>;
  children: ReactNode;
}) {
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form onSubmit={send}>
      {children}
      <button>{action}</button>
    </form>
  );
}
function Amount({
  label,
  min,
  initial,
}: {
  label: string;
  min: number;
  initial?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        name="amount"
        min={min}
        defaultValue={initial}
        max="999999999.99"
        step="0.01"
        required
      />
    </label>
  );
}
export default function OrganizerPage() {
  const { trip } = useTrip();
  return <Workspace key={trip.id} trip={trip} />;
}
function TripPicker({ trip }: { trip: Trip }) {
  const router = useRouter();
  const { data } = useResource<Trip[]>("/api/v1/trips?offset=0");
  const others = data?.filter((t) => t.id !== trip.id && t.role === "owner") ?? [];
  return (
    <div className={styles.picker}>
      <Icon name="trip" />
      <select
        aria-label="Switch trip"
        value={trip.id}
        onChange={(e) =>
          router.push(
            e.target.value === "all"
              ? "/trips"
              : `/trips/${e.target.value}/organizer`,
          )
        }
      >
        <option value={trip.id}>{trip.name}</option>
        {others.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} · {dateLabel(t.start_date)}
          </option>
        ))}
        <option value="all">All trips…</option>
      </select>
    </div>
  );
}

function Reservation({
  tripId,
  booking,
  remove,
}: {
  tripId: string;
  booking: Organizer["reservations"][number];
  remove: () => void;
}) {
  const schedule = bookingSchedule(booking);
  const { dates, stay } = schedule;
  const details = booking.details;
  const start = booking.date ? dateLabel(booking.date) : dates.startLabel;
  const end = schedule.endDate
    ? dateLabel(schedule.endDate)
    : stay && dates.endLabel;
  return (
    <article className={styles.reservation}>
      <div className={styles.row}>
        <div className={styles.kind}>
          {booking.kind === "Airbnb" ? (
            <span className={styles.airbnb}>
              <AirbnbLogo />
            </span>
          ) : (
            <Icon name={booking.kind === "Flight" ? "plane" : "calendar"} />
          )}
          {details?.segments?.length
            ? "Flight"
            : details?.provider || booking.kind}
          {details?.guests && (
            <span className={styles.guests}>
              · {details.guests} {details.guests === "1" ? "guest" : "guests"}
            </span>
          )}
        </div>
        <Remove what={booking.name} onClick={remove} />
      </div>
      <h4>{stay ? dates.title : booking.name}</h4>
      <BookingAddress address={details?.address} />
      {booking.kind === "Flight" && details?.segments?.length ? (
        <FlightSummary segments={details.segments} />
      ) : (
        (start || end) && (
          <div className={styles.when}>
            {start && (
              <div>
                <small>{schedule.startLabel}</small>
                <strong>{start}</strong>
                {schedule.startTime && <span>{schedule.startTime}</span>}
              </div>
            )}
            {end && (
              <>
                <Icon name="arrow" />
                <div>
                  <small>{schedule.endLabel}</small>
                  <strong>{end}</strong>
                  {schedule.endTime && <span>{schedule.endTime}</span>}
                </div>
              </>
            )}
          </div>
        )
      )}
      {booking.inferred && <small>Estimated year</small>}
      <div className={styles.row}>
        {booking.id && (
          <Link
            className={styles.view}
            href={`/trips/${tripId}/bookings/${booking.id}`}
          >
            View details <Icon name="next" />
          </Link>
        )}
        {details?.total && <strong>{details.total}</strong>}
      </div>
    </article>
  );
}

function Remove({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={styles.remove}
      aria-label={`Remove ${what}`}
      title={`Remove ${what}`}
      onClick={onClick}
    >
      <Icon name="trash" />
    </button>
  );
}

function Workspace({ trip }: { trip: Trip }) {
  const { id } = trip;
  const [entry, setEntry] = useState<"reservation" | "expense" | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const path = `/api/v1/trips/${id}/organizer`;
  const api = useAPI();
  const resource = useResource<Organizer>(path);
  const [saved, setSaved] = useState<Organizer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const o =
    saved && saved.revision >= (resource.data?.revision ?? 0)
      ? saved
      : resource.data;
  if (!o)
    return (
      <>
        <ErrorMessage message={resource.error} retry={resource.reload} />
        {resource.loading && <p>Loading organizer…</p>}
      </>
    );
  const current = o;
  async function save(change: Partial<Organizer>) {
    setBusy(true);
    setError("");
    try {
      setSaved(
        await api<Organizer>(path, json("PUT", { ...current, ...change })),
      );
      return true;
    } catch (e) {
      setError((e as Error).message);
      setSaved(current);
      if (e instanceof APIError && e.status === 409) resource.reload();
      return false;
    } finally {
      setBusy(false);
    }
  }
  const spent = o.expenses.reduce((sum, e) => sum + e.cents, 0);
  const totals = new Map<string, number>();
  for (const e of o.expenses)
    totals.set(e.category, (totals.get(e.category) ?? 0) + e.cents);
  const reservations = [...o.reservations].sort((a, b) =>
    (a.date || "9999").localeCompare(b.date || "9999"),
  );
  function closeEntry() {
    setEntry(null);
    setError("");
  }
  return (
    <div className={styles.organizer}>
      <div className={styles.heading}>
        <div>
          <h2>Travel organizer</h2>
          <p>
            {trip.destination} ·{" "}
            {new Intl.DateTimeFormat("en-US", {
              timeZone: "UTC",
              month: "short",
              day: "numeric",
              year: "numeric",
            }).formatRange(new Date(trip.start_date), new Date(trip.end_date))}
          </p>
        </div>
        <TripPicker trip={trip} />
      </div>
      {!entry && <ErrorMessage message={error || resource.error} />}
      <fieldset className={styles.grid} disabled={busy}>
        <Suspense fallback={null}>
          <PlanOpenDays trip={trip} />
        </Suspense>
        <section
          className={styles.panel}
          aria-labelledby="reservations-heading"
        >
          <h3 id="reservations-heading">Reservations</h3>
          <div className={`bookings ${styles.importer}`}>
            <GmailImport
              trip={trip}
              organizer={o}
              onSaved={setSaved}
              onSaving={setBusy}
              reload={resource.reload}
              heading={
                <button
                  className={styles.primary}
                  onClick={() => setEntry("reservation")}
                >
                  <Icon name="plus" />
                  Add reservation
                </button>
              }
            >
              {reservations.length ? (
                reservations.map((r) => (
                  <Reservation
                    key={r.id}
                    tripId={id}
                    booking={r}
                    remove={() =>
                      save({
                        reservations: o.reservations.filter(
                          (item) => item !== r,
                        ),
                      })
                    }
                  />
                ))
              ) : (
                <div className={styles.empty}>
                  <Icon name="calendar" />
                  <strong>No reservations yet</strong>
                  <p>
                    Keep stays, flights and tickets together for{" "}
                    {trip.destination}.
                  </p>
                </div>
              )}
            </GmailImport>
          </div>
        </section>
        <section className={styles.panel} aria-labelledby="budget-heading">
          <div className={styles.row}>
            <h3 id="budget-heading">Trip budget</h3>
            {o.budget > 0 && (
              <button
                className={styles.textButton}
                onClick={() => setEditingBudget(!editingBudget)}
              >
                {editingBudget ? "Cancel" : "Edit budget"}
              </button>
            )}
          </div>
          <div className={styles.summary}>
            <dl>
              <div>
                <dt>Planned budget</dt>
                <dd>{money(o.budget)}</dd>
              </div>
              <div>
                <dt>Expenses</dt>
                <dd>{money(spent)}</dd>
              </div>
            </dl>
            {o.budget > 0 && (
              <progress
                aria-label="Budget spent"
                value={Math.min(spent, o.budget)}
                max={o.budget}
              />
            )}
            {o.budget > 0 && (
              <p
                role="status"
                className={spent > o.budget ? styles.warning : undefined}
              >
                {spent > o.budget
                  ? `Over budget by ${money(spent - o.budget)}`
                  : `Remaining ${money(o.budget - spent)}`}
              </p>
            )}
          </div>
          {(!o.budget || editingBudget) && (
            <EntryForm
              action="Set budget"
              submit={async (f) => {
                const ok = await save({
                  budget: Math.round(Number(value(f, "amount")) * 100),
                });
                if (ok) setEditingBudget(false);
                return ok;
              }}
            >
              <Amount
                label="Budget (USD)"
                min={0}
                initial={o.budget ? o.budget / 100 : undefined}
              />
            </EntryForm>
          )}
          <div className={styles.expenses}>
            <div className={styles.row}>
              <h4>Expenses</h4>
              <button
                className={styles.textButton}
                onClick={() => setEntry("expense")}
              >
                <Icon name="plus" />
                Add expense
              </button>
            </div>
            {o.expenses.length === 0 ? (
              <p>No expenses recorded yet.</p>
            ) : (
              <>
                <ul>
                  {o.expenses.map((e, i) => (
                    <li key={i}>
                      <div>
                        <strong>{e.name}</strong>
                        <small>{e.category}</small>
                      </div>
                      <span>{money(e.cents)}</span>
                      <Remove
                        what={e.name}
                        onClick={() =>
                          save({
                            expenses: o.expenses.filter((_, j) => j !== i),
                          })
                        }
                      />
                    </li>
                  ))}
                </ul>
                <details>
                  <summary>Spending by category</summary>
                  <dl>
                    {Array.from(totals, ([category, total]) => (
                      <div key={category}>
                        <dt>{category}</dt>
                        <dd>{money(total)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </>
            )}
          </div>
        </section>
      </fieldset>
      {entry && (
        <Modal
          title={entry === "expense" ? "Add expense" : "Add reservation"}
          onClose={() => {
            if (!busy) closeEntry();
          }}
        >
          <fieldset className={styles.editor} disabled={busy}>
            <p>{trip.name}</p>
            <ErrorMessage message={error} />
            {entry === "reservation" ? (
              <EntryForm
                action="Save reservation"
                submit={async (f) => {
                  const kind = value(f, "kind");
                  const date = value(f, "Date");
                  const details = {
                    address: value(f, "Address") || undefined,
                    checkout: value(f, "checkout") || undefined,
                    arrival_time: value(f, "arrival_time") || undefined,
                    departure_time: value(f, "departure_time") || undefined,
                  };
                  const issue = timingError(kind, date, details);
                  if (issue) {
                    setError(issue);
                    return false;
                  }
                  if (details.checkout === date) details.checkout = undefined;
                  const ok = await save({
                    reservations: [
                      ...o.reservations,
                      {
                        kind,
                        name: value(f, "Reservation name"),
                        date,
                        reference: value(f, "Confirmation reference"),
                        details: Object.values(details).some(Boolean)
                          ? details
                          : undefined,
                      },
                    ],
                  });
                  if (ok) closeEntry();
                  return ok;
                }}
              >
                <ReservationFields trip={trip} />
              </EntryForm>
            ) : (
              <EntryForm
                action="Save expense"
                submit={async (f) => {
                  const ok = await save({
                    expenses: [
                      ...o.expenses,
                      {
                        name: value(f, "Expense"),
                        category: value(f, "Category"),
                        cents: Math.round(Number(value(f, "amount")) * 100),
                      },
                    ],
                  });
                  if (ok) closeEntry();
                  return ok;
                }}
              >
                <Field label="Expense" />
                <Field label="Category" />
                <Amount label="Amount (USD)" min={0.01} />
              </EntryForm>
            )}
          </fieldset>
        </Modal>
      )}
      <Suggestions id={id} />
    </div>
  );
}

function Suggestions({ id }: { id: string }) {
  const path = `/api/v1/trips/${id}/suggestions`;
  const api = useAPI();
  const config = useResource<{ enabled: boolean }>(path);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!config.data?.enabled) return null;
  async function generate() {
    setBusy(true);
    setError("");
    try {
      setResult(await api<string>(path, json("POST")));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.suggestions}>
      <Icon name="sparkle" />
      <div>
        <h3>Ideas for your trip</h3>
        <p>Share your destination with AI for activity suggestions.</p>
      </div>
      <button className={styles.textButton} disabled={busy} onClick={generate}>
        {busy ? "Generating…" : "Suggest activities"} <Icon name="arrow" />
      </button>
      <ErrorMessage message={error} />
      {result && <p className={styles.result}>{result}</p>}
    </section>
  );
}
