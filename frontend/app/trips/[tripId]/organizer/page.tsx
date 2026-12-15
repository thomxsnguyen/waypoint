"use client";
import {
  Suspense,
  useEffect,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookingAddress, Icon, bookingSchedule } from "@/components/booking-ui";
import { FlightSummary, FlightTimes } from "@/components/flight-itinerary";
import { PlanOpenDays } from "@/components/plan-open-days";
import { GmailImport } from "@/components/bookings";
import { BookingLogo } from "@/components/booking-logos";
import { BookingTimes, timingError } from "@/components/booking-times";
import { dateLabel } from "@/lib/dates";
import styles from "./organizer.module.css";
import { MoveBooking, ReservationList } from "./reservation-tools";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage, Modal } from "@/components/ui";
import {
  APIError,
  json,
  notifyOrganizer,
  useAPI,
  useResource,
} from "@/lib/api";
import { times } from "@/lib/flight-details";
import { kinds, sameBooking, type Booking } from "@/lib/gmail";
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
  initial,
}: {
  label: string;
  type?: string;
  optional?: boolean;
  initial?: string;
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
        defaultValue={initial}
        maxLength={label === "Address" ? 720 : 200}
        required={!optional}
      />
    </label>
  );
}
// Fields available when creating a manual reservation. The API omits
// empty optional fields and may return keys in a different order.
function matchesDraft(saved: Booking, draft: Booking) {
  return (
    saved.kind === draft.kind &&
    saved.name === draft.name &&
    saved.date === draft.date &&
    saved.reference === draft.reference &&
    saved.details?.address === draft.details?.address &&
    JSON.stringify(saved.details?.passengers) ===
      JSON.stringify(draft.details?.passengers) &&
    saved.details?.checkout === draft.details?.checkout &&
    saved.details?.arrival_time === draft.details?.arrival_time &&
    saved.details?.departure_time === draft.details?.departure_time
  );
}

function ReservationForm({
  trip,
  booking,
  submit,
}: {
  trip: Trip;
  booking?: Booking;
  submit: (next: Booking) => Promise<boolean>;
}) {
  // Keep the identity of this draft through a retry, even without a
  // confirmation code. A new dialog always gets a new identity.
  const [draftID] = useState(() => booking?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState(booking?.kind ?? kinds[0]);
  const [legs, setLegs] = useState(booking?.details?.segments);
  const [issue, setIssue] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    // In-app Back doesn't unload the document. WebKit skips an extra entry
    // after a canceled navigate event, so restore its entry at popstate.
    const entry = window.navigation?.currentEntry?.key;
    function restore(event: PopStateEvent) {
      event.stopImmediatePropagation();
      if (entry) window.navigation.traverseTo(entry);
    }
    function checkTraversal(event: NavigateEvent) {
      if (
        event.navigationType !== "traverse" ||
        !event.destination.sameDocument ||
        event.destination.key === entry ||
        !event.cancelable ||
        window.confirm("Discard your unsaved reservation changes?")
      )
        return;
      if (entry && navigator.vendor === "Apple Computer, Inc.")
        window.addEventListener("popstate", restore, {
          capture: true,
          once: true,
        });
      else event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    window.navigation?.addEventListener("navigate", checkTraversal);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.navigation?.removeEventListener("navigate", checkTraversal);
      window.removeEventListener("popstate", restore, true);
    };
  }, [dirty]);
  const old = booking?.details;
  const structured = !!legs?.length;
  const initial = {
    ...old,
    arrival_time: times(old?.arrival_time ?? "")[0],
    departure_time: times(old?.departure_time ?? "")[0],
  };
  return (
    <EntryForm
      action={booking ? "Save changes" : "Save reservation"}
      onChange={() => setDirty(true)}
      submit={async (f) => {
        const date = structured
          ? (legs[0].departure_date ?? "")
          : value(f, "Date");
        const passengers = value(f, "passengers")
          .split(/\r?\n/)
          .map((name) => name.trim())
          .filter(Boolean);
        if (
          passengers.length > 50 ||
          passengers.some((name) => [...name].length > 120)
        ) {
          setIssue(
            "Add up to 50 passengers with names of 120 characters or fewer.",
          );
          return false;
        }
        const details = {
          ...old,
          address: value(f, "Address") || undefined,
          ...(structured
            ? { segments: legs }
            : {
                passengers:
                  kind === "Flight" && passengers.length
                    ? passengers
                    : undefined,
                checkout: value(f, "checkout") || undefined,
                arrival_time: value(f, "arrival_time") || undefined,
                departure_time: value(f, "departure_time") || undefined,
              }),
        };
        if (!structured) {
          const problem = timingError(kind, date, details);
          if (problem) {
            setIssue(problem);
            return false;
          }
          if (details.checkout === date) details.checkout = undefined;
          // Preserve the original text from a confirmation when the user only
          // edited another field (the time input itself uses a 24-hour clock).
          for (const key of ["departure_time", "arrival_time"] as const)
            if (old?.[key] && initial[key] === details[key])
              details[key] = old[key];
        }
        setIssue("");
        return submit({
          ...booking,
          id: draftID,
          kind,
          date,
          name: value(f, "Reservation name"),
          reference: value(f, "Confirmation reference"),
          inferred: booking?.date === date && booking.inferred,
          details: Object.values(details).some(Boolean) ? details : undefined,
        });
      }}
    >
      <ErrorMessage message={issue} />
      <label>
        Type
        <select
          name="kind"
          disabled={!!booking}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <Field label="Reservation name" initial={booking?.name} />
      {structured ? (
        <FlightTimes segments={legs} onChange={setLegs} />
      ) : (
        <>
          <Field
            label="Date"
            type="date"
            initial={booking?.date}
            optional={!!booking?.source_hash}
          />
          <BookingTimes trip={trip} kind={kind} key={kind} details={initial} />
          {kind === "Flight" && (
            <label>
              Passengers <span className="optional">(optional)</span>
              <textarea
                name="passengers"
                aria-label="Passengers"
                defaultValue={old?.passengers?.join("\n")}
                rows={2}
                placeholder="One name per line"
              />
            </label>
          )}
        </>
      )}
      <Field label="Address" optional initial={old?.address} />
      <Field
        label="Confirmation reference"
        optional
        initial={booking?.reference}
      />
    </EntryForm>
  );
}
function EntryForm({
  action,
  submit,
  onChange,
  children,
}: {
  action: string;
  submit: (form: FormData) => Promise<boolean>;
  onChange?: () => void;
  children: ReactNode;
}) {
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form onSubmit={send} onChange={onChange}>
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
  const others =
    data?.filter((t) => t.id !== trip.id && t.role === "owner") ?? [];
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
  edit,
  move,
  remove,
}: {
  tripId: string;
  booking: Organizer["reservations"][number];
  edit: () => void;
  move: () => void;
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
          <BookingLogo booking={booking} />
          {details?.provider || booking.kind}
          {details?.guests && (
            <span className={styles.guests}>
              · {details.guests} {details.guests === "1" ? "guest" : "guests"}
            </span>
          )}
        </div>
        <div className={styles.row}>
          <button
            type="button"
            aria-label={"Edit " + booking.name}
            className={styles.textButton}
            onClick={edit}
          >
            Edit
          </button>
          {booking.id && (
            <button
              type="button"
              aria-label={"Move " + booking.name}
              className={styles.textButton}
              onClick={move}
            >
              Move
            </button>
          )}
          <Remove what={booking.name} onClick={remove} />
        </div>
      </div>
      {booking.status === "cancelled" && (
        <span className={styles.cancelled}>Cancelled</span>
      )}
      <h4>{stay ? dates.title : booking.name}</h4>
      <BookingAddress address={details?.address} />
      {booking.kind === "Flight" &&
        !details?.segments?.length &&
        !!details?.passengers?.length && (
          <small>Passengers · {details.passengers.join(" · ")}</small>
        )}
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
  const [editing, setEditing] = useState<Booking>();
  const [removing, setRemoving] = useState<Booking>();
  const [moving, setMoving] = useState<Booking>();
  const [moved, setMoved] = useState<Trip>();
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
  async function save(change: Partial<Organizer>, creation?: Booking) {
    setBusy(true);
    setError("");
    try {
      setSaved(
        await api<Organizer>(path, json("PUT", { ...current, ...change })),
      );
      return true;
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "We couldn’t confirm the save. Check your connection and try again."
          : (e as Error).message,
      );
      if (e instanceof APIError && e.status === 409) {
        const latest = await api<Organizer>(path).catch(() => null);
        if (!latest) {
          resource.reload();
          return false;
        }
        setSaved(latest);
        // A prior PUT may have committed before its response was lost.
        // Only acknowledge the same draft with the same saved values.
        if (creation) {
          const row = latest.reservations.find((r) => r.id === creation.id);
          if (row && matchesDraft(row, creation)) return true;
        }
      }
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
    setEditing(undefined);
    setRemoving(undefined);
    setMoving(undefined);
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
      {!entry && !removing && !moving && (
        <ErrorMessage message={error || resource.error} />
      )}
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
              {moved && (
                <p role="status">
                  Booking moved.{" "}
                  <Link
                    className="text-link"
                    href={`/trips/${moved.id}/organizer`}
                  >
                    View {moved.name} →
                  </Link>
                </p>
              )}
              {reservations.length ? (
                <ReservationList bookings={reservations}>
                  {(r) => (
                    <Reservation
                      key={r.id}
                      tripId={id}
                      booking={r}
                      edit={() => {
                        setEditing(r);
                        setEntry("reservation");
                        setError("");
                      }}
                      move={() => {
                        setMoving(r);
                        setMoved(undefined);
                        setError("");
                      }}
                      remove={() => {
                        setRemoving(r);
                        setError("");
                      }}
                    />
                  )}
                </ReservationList>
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
      {moving && (
        <MoveBooking
          origin={trip}
          booking={moving}
          busy={busy}
          error={error}
          onClose={closeEntry}
          hasExpense={o.expenses.some((e) => e.reservation_id === moving.id)}
          move={async (target) => {
            if (busy || !moving.id) return;
            if (!o.reservations.includes(moving)) {
              setError(
                "This organizer changed. Close and review the latest booking.",
              );
              return;
            }
            setBusy(true);
            setError("");
            try {
              setSaved(
                await api<Organizer>(
                  path + "/move",
                  json("POST", {
                    reservation_id: moving.id,
                    destination_trip_id: target.id,
                    revision: o.revision,
                  }),
                ),
              );
              notifyOrganizer(path);
              notifyOrganizer(`/api/v1/trips/${target.id}/organizer`);
              setMoved(target);
              closeEntry();
            } catch (e) {
              setError(
                e instanceof TypeError
                  ? "We couldn’t confirm the move. Check both trips before trying again."
                  : (e as Error).message,
              );
              if (e instanceof APIError && e.status === 409) resource.reload();
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {removing && (
        <Modal
          title="Remove booking?"
          onClose={() => {
            if (!busy) closeEntry();
          }}
        >
          <p>
            <strong>{removing.name}</strong>
            {removing.date && " · " + dateLabel(removing.date)}
          </p>
          <p>
            This removes the booking from this trip in Waypoint. It won’t cancel
            your reservation or delete any email.
          </p>
          <ErrorMessage message={error} />
          <div className="actions end">
            <button className="secondary" disabled={busy} onClick={closeEntry}>
              Cancel
            </button>
            <button
              className="danger-fill"
              disabled={busy}
              onClick={async () => {
                if (!o.reservations.includes(removing)) {
                  setError(
                    "The organizer changed. Close this dialog and review the latest booking.",
                  );
                  return;
                }
                if (
                  await save({
                    reservations: o.reservations.filter(
                      (item) => item !== removing,
                    ),
                  })
                )
                  closeEntry();
              }}
            >
              Remove booking
            </button>
          </div>
        </Modal>
      )}
      {entry && (
        <Modal
          title={
            entry === "expense"
              ? "Add expense"
              : editing
                ? "Edit reservation"
                : "Add reservation"
          }
          onClose={() => {
            if (!busy) closeEntry();
          }}
        >
          <fieldset className={styles.editor} disabled={busy}>
            <p>{trip.name}</p>
            <ErrorMessage message={error} />
            {entry === "reservation" ? (
              <ReservationForm
                trip={trip}
                booking={editing}
                submit={async (next) => {
                  if (
                    (editing && !o.reservations.includes(editing)) ||
                    (!editing && o.reservations.some((r) => r.id === next.id))
                  ) {
                    setError(
                      "The organizer changed. Close this dialog and review the latest booking.",
                    );
                    return false;
                  }
                  if (
                    next.reference &&
                    o.reservations.some(
                      (r) =>
                        r !== editing &&
                        r.date === next.date &&
                        r.name.toLowerCase() === next.name.toLowerCase() &&
                        sameBooking(r, next),
                    )
                  ) {
                    setError(
                      "This reservation is already saved. Check the confirmation reference.",
                    );
                    return false;
                  }
                  const ok = await save(
                    {
                      reservations: editing
                        ? o.reservations.map((r) => (r === editing ? next : r))
                        : [...o.reservations, next],
                    },
                    editing ? undefined : next,
                  );
                  if (ok) closeEntry();
                  return ok;
                }}
              />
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
