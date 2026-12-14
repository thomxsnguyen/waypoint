import { monthIndex } from "./booking-details";
import { carriers } from "./flight-details";
import type { FlightSegment } from "./types";

// Priceline prints the year in the trip summary, then just a weekday,
// month and day over each direction (including its connecting flights).
function departureDates(summary: string) {
  const dates = new Map<string, string | undefined>();
  for (const [, name, d, year] of summary.matchAll(
    /\b([a-z]{3,9}) (\d{1,2})(?: ?, ?| )(\d{4})\b/gi,
  )) {
    const m = monthIndex(name);
    const date = new Date(Date.UTC(+year, m, +d));
    if (
      date.getUTCFullYear() !== +year ||
      date.getUTCMonth() !== m ||
      date.getUTCDate() !== +d
    )
      continue;
    const key = `${m}/${+d}`;
    const iso = date.toISOString().slice(0, 10);
    dates.set(key, dates.has(key) && dates.get(key) !== iso ? undefined : iso);
  }
  return dates;
}

function localTime(clock: string) {
  const [, hour, minute, period] = clock.match(/(\d+):([0-5]\d) ?([AP]M)/i)!;
  const h = (+hour % 12) + (period.toUpperCase() === "PM" ? 12 : 0);
  return String(h).padStart(2, "0") + ":" + minute;
}

export function pricelineFlight(
  text: string,
): { segments: FlightSegment[]; reference?: string } | undefined {
  if (!/\bPriceline\b/i.test(text)) return;
  const [header, table] = text
    .replace(/\s+/g, " ")
    .split(/\bFlight Information\b/i);
  if (!table) return;
  const dates = departureDates(header.split(/\bYour flight to\b/i).at(-1)!);
  const itinerary = table.split(/\bPassengers and Tickets?\b/i, 1)[0];
  const headings = [
    ...itinerary.matchAll(
      /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? ([a-z]{3,9}) (\d{1,2})\b/gi,
    ),
  ];
  const segments: FlightSegment[] = [];
  let reference: string | undefined;
  for (const [i, heading] of headings.entries()) {
    const departure_date = dates.get(
      `${monthIndex(heading[1])}/${+heading[2]}`,
    );
    const section = itinerary.slice(heading.index, headings[i + 1]?.index);
    // The airline and flight number end each row. Bound the search by
    // the next airport pair so a partial row can't steal its details.
    const routes = [...section.matchAll(/\b([A-Z]{3}) ([A-Z]{3})\b/g)];
    for (const [j, route] of routes.entries()) {
      const [, origin, destination] = route;
      const row = section.slice(route.index, routes[j + 1]?.index);
      const times = row.match(
        /\bConfirmation number[: #]+([a-z0-9]{5,12}) ((?:1[0-2]|0?[1-9]):[0-5]\d ?[ap]m) ?[-–—] ?((?:1[0-2]|0?[1-9]):[0-5]\d ?[ap]m)\b/i,
      );
      const flight = row.match(
        /\b(Premium Economy|Basic Economy|Economy|Business|First|Main Cabin)(?: Class)? ([\p{L} .'-]{2,60}) Flight #?(\d{1,4})\b/iu,
      );
      if (!times || !flight || origin === destination) continue;
      const code = times[1].toUpperCase();
      if (reference && reference !== code) return;
      reference = code;
      const [, cabin, airline, number] = flight;
      const prefix = Object.keys(carriers).find(
        (key) => carriers[key].toLowerCase() === airline.toLowerCase(),
      );
      segments.push({
        origin,
        destination,
        airline,
        flight_number: (prefix ?? "") + number,
        departure_date,
        departure_time: localTime(times[2]),
        arrival_time: localTime(times[3]),
        cabin,
      });
      if (segments.length > 24) return;
    }
  }
  if (segments.length) return { segments, reference };
}
