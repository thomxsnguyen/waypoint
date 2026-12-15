import type { Booking } from "./gmail";
import type { FlightSegment } from "./types";

export function flightTitle(segments: FlightSegment[]) {
  const leg = segments[0];
  const parts = [leg.airline, segments.length === 1 && leg.flight_number];
  return (parts.filter(Boolean).join(" · ") || "Flight itinerary").slice(
    0,
    120,
  );
}

// Use fixed carrier lookup pages. Never follow an email redirect or put
// the traveler's reservation code or name in an outgoing airline URL.
const managePages = new Map([
  ["UA", "https://www.united.com/en/us/manageres/mytrips"],
  ["AA", "https://www.aa.com/reservations/findReservationAccess"],
  ["DL", "https://www.delta.com/my-trips/search"],
  ["WN", "https://www.southwest.com/air/manage-reservation/"],
  ["AS", "https://reservations.alaskaair.com/reservation"],
  ["B6", "https://www.jetblue.com/manage-trips"],
]);

export function manageFlight(segments: FlightSegment[]) {
  const codes = new Set(
    segments.map(
      (leg) => leg.flight_number?.match(/^([A-Z0-9]{2})\d{1,4}$/)?.[1],
    ),
  );
  const [carrier] = codes;
  if (carrier && codes.size === 1) return managePages.get(carrier);
}

function sameRoute(a: FlightSegment, b: FlightSegment) {
  return a.origin === b.origin && a.destination === b.destination;
}

// A boarding pass may omit the reservation code. A generic flight subject
// and date alone cannot identify one flight among several on the same day.
export function sharesFlight(a: FlightSegment[], b: FlightSegment[]) {
  return a.some((leg) =>
    b.some(
      (other) =>
        sameRoute(leg, other) &&
        !!leg.departure_date &&
        leg.departure_date === other.departure_date &&
        !!leg.flight_number &&
        leg.flight_number === other.flight_number,
    ),
  );
}

// Called only after identity has been established. Keep selected/saved
// values, adding fields from a second receipt and legs from the same booking.
export function mergeFlight(primary: Booking, extra: Booking): Booking {
  const segments = [...(primary.details?.segments ?? [])];
  for (const leg of extra.details?.segments ?? []) {
    let index = segments.findIndex(
      (s) =>
        sameRoute(s, leg) &&
        (!s.flight_number ||
          !leg.flight_number ||
          s.flight_number === leg.flight_number) &&
        (!s.departure_date ||
          !leg.departure_date ||
          s.departure_date === leg.departure_date),
    );
    // A receipt can predate a reviewed correction or a newer schedule. Only
    // fill gaps when the saved route and flight number identify one leg.
    if (
      index < 0 &&
      (primary.id || primary.change === "rescheduled") &&
      leg.flight_number
    ) {
      const matches = segments.filter(
        (s) => sameRoute(s, leg) && s.flight_number === leg.flight_number,
      );
      if (matches.length === 1) index = segments.indexOf(matches[0]);
    }
    if (index >= 0) {
      const existing = segments[index];
      const current = {
        ...leg,
        ...Object.fromEntries(
          Object.entries(existing).filter(([, value]) => value),
        ),
      };
      for (const [date, time, offset] of [
        ["arrival_date", "arrival_time", "arrival_offset"],
        ["departure_date", "departure_time", "departure_offset"],
      ] as const) {
        // A manual change may have cleared the original offset intentionally.
        if (
          (existing[date] && existing[date] !== leg[date]) ||
          (existing[time] && existing[time] !== leg[time])
        ) {
          current[offset] = existing[offset];
        }
      }
      if (leg.passengers?.length && existing.passengers?.length)
        current.passengers = [
          ...new Set([...existing.passengers, ...leg.passengers]),
        ];
      segments[index] = current;
    } else {
      // Preserve the original order within a confirmation, even across
      // the date line. Insert a separate earlier outbound before its return.
      const before = segments.findIndex(
        (s) =>
          leg.departure_date &&
          s.departure_date &&
          leg.departure_date < s.departure_date,
      );
      segments.splice(before < 0 ? segments.length : before, 0, leg);
    }
  }
  const details = { ...extra.details, ...primary.details };
  if (segments.length) details.segments = segments;
  const existing = primary.details?.segments;
  const defaultTitle = existing?.length ? flightTitle(existing) : primary.name;
  return {
    ...primary,
    details,
    name:
      segments.length && !primary.id && primary.name === defaultTitle
        ? flightTitle(segments)
        : primary.name,
    date: segments[0]?.departure_date || primary.date || extra.date,
    reference: primary.reference || extra.reference,
  };
}

export function duringTrip(
  segments: FlightSegment[],
  start: string,
  end: string,
) {
  return segments.some((leg) =>
    [leg.departure_date, leg.arrival_date].some(
      (date) => date && start <= date && date <= end,
    ),
  );
}
