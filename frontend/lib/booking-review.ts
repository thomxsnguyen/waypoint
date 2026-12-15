import { sameBooking, type Booking } from "./gmail";
import { mergeFlight } from "./flight-bookings";
import type { FlightSegment } from "./types";

export type ReviewRow = Booking & { selected: boolean; before?: Booking };

function mergeBooking(rows: ReviewRow[], candidate: Booking) {
  const i = rows.findIndex((r) => sameBooking(r, candidate));
  if (i < 0) {
    rows.push({ ...candidate, selected: false });
    return;
  }
  const row = rows[i];
  if (
    row.kind === "Flight" &&
    (row.details?.segments || candidate.details?.segments)
  ) {
    // An itinerary can link a boarding pass (no code) to a return
    // receipt we saw earlier (same code, different leg).
    let merged = mergeFlight(row, candidate);
    let selected = row.selected;
    for (let j = rows.length - 1; j > i; j--) {
      if (!sameBooking(merged, rows[j])) continue;
      selected ||= rows[j].selected;
      merged = mergeFlight(merged, rows[j]);
      rows.splice(j, 1);
    }
    rows[i] = { ...merged, selected };
    return;
  }
  const preferDate =
    candidate.date && (!row.date || (row.inferred && !candidate.inferred));
  rows[i] = {
    ...row,
    details: { ...candidate.details, ...row.details },
    date: preferDate ? candidate.date : row.date,
    inferred: preferDate ? candidate.inferred : row.inferred,
    reference: row.reference || candidate.reference,
  };
}

export class ReviewHistory {
  saved = new Set<string>();
  cancelled = new Set<string>();
  updated = new Set<string>();
  manual = new Set<string>();

  get advisory() {
    return this.manual.size
      ? "A change notice needs review. Check the original itinerary for " +
          [...this.manual].slice(0, 3).join(", ") +
          " before editing it in the Organizer."
      : "";
  }
}

function referenceKey(b: Booking) {
  return b.kind + "/" + b.reference.toUpperCase().replace(/[\s-]/g, "");
}

// Only replace explicit schedule fields. A notice for one leg must not
// remove return flights, traveler assignments or hand-corrected details.
function revisedLeg(old: FlightSegment, incoming: FlightSegment) {
  const next = { ...old };
  for (const [date, time, offset] of [
    ["departure_date", "departure_time", "departure_offset"],
    ["arrival_date", "arrival_time", "arrival_offset"],
  ] as const) {
    if (incoming[date]) next[date] = incoming[date];
    if (incoming[time]) next[time] = incoming[time];
    if (next[date] !== old[date] || next[time] !== old[time])
      next[offset] = incoming[offset];
  }
  return next;
}

function revisedBooking(old: Booking, candidate: Booking): Booking | undefined {
  const updated = { ...old, details: { ...old.details } };
  const saved = old.details?.segments;
  const incoming = candidate.details?.segments;
  if (saved?.length) {
    if (!incoming?.length) return;
    const segments = [...saved];
    const used = new Set<number>();
    for (const leg of incoming) {
      const matches = saved.filter(
        (s) =>
          s.origin === leg.origin &&
          s.destination === leg.destination &&
          (!s.flight_number ||
            !leg.flight_number ||
            s.flight_number === leg.flight_number),
      );
      if (matches.length !== 1) return;
      const index = saved.indexOf(matches[0]);
      if (used.has(index)) return;
      used.add(index);
      segments[index] = revisedLeg(saved[index], leg);
    }
    updated.details.segments = segments;
    updated.date = segments[0].departure_date || old.date;
  } else if (incoming?.length) {
    // A manual flight uses the trip clock. Converting it to airport clocks
    // here would silently discard information.
    return;
  } else {
    if (candidate.date) updated.date = candidate.date;
    for (const key of ["checkout", "arrival_time", "departure_time"] as const) {
      const value = candidate.details?.[key];
      if (value) updated.details[key] = value;
    }
    if (updated.details.checkout && updated.details.checkout <= updated.date)
      return;
    if (!old.details && !Object.keys(updated.details).length) return;
  }
  if (JSON.stringify(updated) === JSON.stringify(old)) return;
  return updated;
}

// Gmail lists newest first. Repeated scans of the same advisory should
// never undo an approved update with an older receipt in the same search.
export function collectCandidates(
  rows: ReviewRow[],
  saved: Booking[],
  batch: Booking[],
  history: ReviewHistory,
) {
  for (const candidate of batch) {
    const key = referenceKey(candidate);
    // An explicit notice may change a hotel's arrival date and title. Require
    // an unambiguous saved code instead of relying on the old travel dates.
    const byCode = candidate.reference && candidate.change;
    const match = saved.filter((item) =>
      byCode ? referenceKey(item) === key : sameBooking(item, candidate),
    );
    const existing = match[0];
    if (byCode && history.updated.has(key)) continue;
    if (
      byCode &&
      (match.length > 1 ||
        (candidate.change === "cancelled" &&
          (existing?.details?.segments?.length ?? 0) > 1))
    ) {
      // One cancelled flight is insufficient evidence to cancel a whole
      // itinerary. Leave the other legs and the saved booking untouched.
      history.manual.add(candidate.reference);
      history.updated.add(key);
      continue;
    }
    if (candidate.reference && candidate.change === "cancelled") {
      history.cancelled.add(key);
      for (let i = rows.length - 1; i >= 0; i--) {
        if (!rows[i].before && sameBooking(rows[i], candidate))
          rows.splice(i, 1);
      }
    } else if (history.cancelled.has(key)) continue;
    if (!existing) {
      if (candidate.change !== "cancelled") {
        if (byCode) history.updated.add(key);
        mergeBooking(rows, candidate);
      }
      continue;
    }
    if (
      candidate.change &&
      match.length === 1 &&
      existing.id &&
      !existing.status &&
      candidate.reference &&
      key === referenceKey(existing) &&
      !history.updated.has(key)
    ) {
      history.updated.add(key);
      const next =
        candidate.change === "cancelled"
          ? { ...existing, status: "cancelled" as const }
          : revisedBooking(existing, candidate);
      if (next) {
        rows.push({
          ...next,
          change: candidate.change,
          before: existing,
          selected: false,
        });
        continue;
      }
    }
    if (!rows.some((row) => row.before?.id === existing.id))
      history.saved.add(
        existing.id || existing.source_hash || candidate.source_hash!,
      );
  }
}
