import { useState, type ReactNode } from "react";
import { ErrorMessage, Modal } from "@/components/ui";
import { useResource } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { kinds, type Booking } from "@/lib/gmail";
import type { Trip } from "@/lib/types";
import styles from "./organizer.module.css";

const normalize = (v: string) =>
  v.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

function matches(booking: Booking, query: string) {
  if (!query) return true;
  const { name, kind, date, reference, details } = booking;
  // Search only traveler-facing fields, never the source hash or private URLs.
  const haystack = normalize(
    [
      name,
      kind,
      date,
      reference,
      reference.replace(/[^\p{L}\p{N}]/gu, ""),
      details?.provider,
      details?.address,
      details?.checkout,
      ...(details?.passengers ?? []),
      ...(details?.segments?.flatMap((s) => [
        s.origin,
        s.destination,
        s.airline,
        s.flight_number,
        s.departure_date,
        s.arrival_date,
        ...(s.passengers ?? []),
      ]) ?? []),
    ].join(" "),
  );
  return query.split(/\s+/).every((part) => haystack.includes(part));
}

export function ReservationList({
  bookings,
  children,
}: {
  bookings: Booking[];
  children: (booking: Booking) => ReactNode;
}) {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const query = normalize(text.trim());
  const filtered = bookings.filter(
    (booking) =>
      (!filter ||
        (filter === "cancelled"
          ? booking.status === filter
          : booking.kind === filter)) &&
      matches(booking, query),
  );
  return (
    <>
      <div className={styles.filters}>
        <input
          type="search"
          aria-label="Search reservations"
          placeholder="Name, provider or code"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select
          value={filter}
          aria-label="Filter reservations"
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">All types</option>
          {kinds.map((kind) => (
            <option key={kind}>{kind}</option>
          ))}
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      {(text || filter) && (
        <div className={styles.row}>
          <small aria-live="polite">
            {filtered.length
              ? `${filtered.length} of ${bookings.length} reservations`
              : "No matching reservations"}
          </small>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setText("");
              setFilter("");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {filtered.map(children)}
    </>
  );
}

export function MoveBooking({
  origin,
  booking,
  hasExpense,
  busy,
  error,
  onClose,
  move,
}: {
  origin: Trip;
  booking: Booking;
  hasExpense: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  move: (trip: Trip) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [choice, setChoice] = useState("");
  const trips = useResource<Trip[]>(`/api/v1/trips?offset=${offset}`);
  const destinations =
    trips.data?.filter((t) => t.id !== origin.id && t.role === "owner") ?? [];
  const target = destinations.find((t) => t.id === choice);
  return (
    <Modal
      title="Move reservation"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className={styles.move}>
        <div>
          <strong>{booking.name}</strong>
          <p>
            {origin.name}
            {booking.date && " · " + dateLabel(booking.date)}
          </p>
        </div>
        <ErrorMessage message={trips.error} retry={trips.reload} />
        {trips.loading ? (
          <p role="status">Loading trips…</p>
        ) : destinations.length ? (
          <label>
            Move to
            <select
              aria-label="Move to"
              disabled={busy}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
            >
              <option value="">Choose another trip</option>
              {destinations.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {dateLabel(t.start_date)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          !trips.error && (
            <p>
              {offset || trips.data?.length === 50
                ? "No other trips you own on this page."
                : "Create another trip before moving this booking."}
            </p>
          )
        )}
        {(offset > 0 || trips.data?.length === 50) && (
          <div className={styles.row}>
            <button
              className={styles.textButton}
              disabled={!offset || busy}
              onClick={() => {
                setChoice("");
                setOffset(offset - 50);
              }}
            >
              Previous trips
            </button>
            <button
              className={styles.textButton}
              disabled={trips.data?.length !== 50 || busy}
              onClick={() => {
                setChoice("");
                setOffset(offset + 50);
              }}
            >
              More trips
            </button>
          </div>
        )}
        {target && (
          <div className={styles.review}>
            <strong>{target.destination}</strong>
            <p>
              {dateLabel(target.start_date)} – {dateLabel(target.end_date)}
            </p>
            <p>
              This booking will leave {origin.name}. Its saved dates and times
              stay the same.
            </p>
            {booking.date &&
              (booking.date < target.start_date ||
                booking.date > target.end_date) && (
                <strong className={styles.warning}>
                  The booking starts outside these trip dates.
                </strong>
              )}
            {hasExpense && <p>The recorded expense stays in {origin.name}.</p>}
          </div>
        )}
        <ErrorMessage message={error} />
        <div className="actions end">
          <button className="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            disabled={busy || !target}
            onClick={() => target && move(target)}
          >
            {busy ? "Moving…" : "Move booking"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
