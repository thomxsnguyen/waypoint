import { airportCodes } from "./airport-search";
import { tripPlaces, type Booking } from "./gmail";
import type { Trip } from "./types";

const normalize = (value: string) =>
  " " +
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() +
  " ";

export async function indexTrip(trip: Trip, stops: string[] = []) {
  const names = tripPlaces(trip.destination, stops);
  return {
    trip,
    names: names.map(normalize),
    airports: await airportCodes(names),
  };
}

export type TripMatch = Awaited<ReturnType<typeof indexTrip>>;

// A single date match is weak evidence. Prefer a place or endpoint on a
// matching day. Ties stay unassigned and only an explicit click redirects a save.
export function suggestTrip(booking: Booking, index: TripMatch[]) {
  const text = normalize([booking.name, booking.details?.address].join(" "));
  const segments = booking.details?.segments ?? [];
  const dates = segments.length
    ? segments.flatMap((s) => [s.departure_date, s.arrival_date])
    : [booking.date, booking.details?.checkout];
  const dated = dates.some(Boolean) && !booking.inferred;
  let best = 0;
  let winner: Trip | undefined;
  for (const { trip, names, airports } of index) {
    if (trip.role !== "owner") continue;
    const overlaps =
      dates.some(
        (date) => date && trip.start_date <= date && date <= trip.end_date,
      ) ||
      (booking.date &&
        booking.details?.checkout &&
        booking.date <= trip.start_date &&
        booking.details.checkout >= trip.end_date);
    if (dated && !overlaps) continue;
    const location =
      names.some((name) => text.includes(name)) ||
      segments.some(
        (s) => airports.includes(s.destination) || airports.includes(s.origin),
      );
    if (!location && !dated) continue;
    const score = location ? 2 : 1;
    if (score > best) {
      best = score;
      winner = trip;
    } else if (score === best) winner = undefined;
  }
  return winner;
}
