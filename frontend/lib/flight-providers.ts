import { carriers, dates, times } from "./flight-details";
import type { FlightSegment } from "./types";
import { pricelineFlight } from "./priceline-flight";
import airportNames from "./airport-names.json";

const airlines = new Map([
  ["delta.com", "DL"],
  ["united.com", "UA"],
  ["aa.com", "AA"],
  ["southwest.com", "WN"],
  ["alaskaair.com", "AS"],
  ["jetblue.com", "B6"],
  ["spirit.com", "NK"],
  ["airpremia.com", "YP"],
  ["flyairseoul.com", "RS"],
  ["koreanair.com", "KE"],
  ["aircanada.com", "AC"],
  ["airfrance.com", "AF"],
  ["ana.co.jp", "NH"],
  ["flyasiana.com", "OZ"],
  ["britishairways.com", "BA"],
  ["cathaypacific.com", "CX"],
  ["hawaiianairlines.com", "HA"],
  ["jal.co.jp", "JL"],
  ["lufthansa.com", "LH"],
  ["singaporeair.com", "SQ"],
  ["flyfrontier.com", "F9"],
  ["klm.com", "KL"],
  ["emirates.com", "EK"],
  ["qatarairways.com", "QR"],
  ["vietnamairlines.com", "VN"],
  ["evaair.com", "BR"],
  ["china-airlines.com", "CI"],
  ["turkishairlines.com", "TK"],
  ["qantas.com", "QF"],
  ["ryanair.com", "FR"],
  ["easyjet.com", "U2"],
  ["airasia.com", "AK"],
  ["vietjetair.com", "VJ"],
]);

export const airlineDomains = Array.from(airlines.keys());

// Resolve flight-only agencies without treating their domains as carriers
// in flight-number lookups or as hotels in the stay directory.
const flightAgencies = new Map([
  ["cheapoair.com", "CheapOair"],
  ["kiwi.com", "Kiwi.com"],
]);

export function airlineSender(sender: string) {
  const host = sender
    .trim()
    .match(/@([a-z0-9.-]+)>?$/i)?.[1]
    .toLowerCase();
  if (!host) return;
  for (const [domain, code] of airlines) {
    if (host === domain || host.endsWith("." + domain)) return carriers[code];
  }
  for (const [domain, agency] of flightAgencies) {
    if (host === domain || host.endsWith("." + domain)) return agency;
  }
}

// Gmail matches separate words anywhere in the email. Searching for Air
// Seoul as a phrase avoids other airlines merely flying to Seoul.
export function airlineQuery(keyword: string) {
  const term = keyword.trim().replace(/\s+/g, " ").toLowerCase();
  for (const [domain, code] of airlines) {
    const name = carriers[code];
    if (term === name.toLowerCase() || term === domain)
      return `{from:${domain} "${name}"${code === "RS" ? ' "에어서울"' : ""}}`;
  }
}

type Itinerary = {
  provider: string;
  reference?: string;
  segments: FlightSegment[];
};

// Air Premia puts the aircraft and flight number AFTER both airports.
// The next pair of times are check-in hours, not scheduled flight times.
function premia(body: string): Itinerary | undefined {
  const reference = body.match(
    /Booking No\.? Status ([A-Z0-9]{5,12}) Confirmed\b/,
  )?.[1];
  if (!reference) return;
  const segments: FlightSegment[] = [];
  for (const row of body
    .split(/Itinerary \d+ From To Aircraft · Flight /)
    .slice(1)) {
    const [schedule, fare] = row.split(/Fare Class/, 2);
    const number = schedule.match(/\bYP ?(\d{1,4})\b/);
    const points = [
      ...schedule.matchAll(
        /\b([A-Z]{3}) [^·]{1,65}?((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Za-z]+ \d{4}, \d\d?:\d\d)/g,
      ),
    ];
    if (!number || points.length !== 2) continue;
    const [[, origin, departure], [, destination, arrival]] = points;
    const seat = fare
      ?.split("Special Requests")[1]
      ?.split("Notes")[0]
      ?.match(/\b\d{1,3}[A-Z]\b/g);
    segments.push({
      origin,
      destination,
      flight_number: "YP" + number[1],
      airline: carriers.YP,
      departure_date: dates(departure)[0],
      departure_time: times(departure)[0],
      arrival_date: dates(arrival)[0],
      arrival_time: times(arrival)[0],
      cabin: fare?.match(
        /\b((?:Premium )?Economy(?: Standard| Flex| Lite)?|Premia 42)\b/i,
      )?.[1],
      seat: seat?.length === 1 ? seat[0] : undefined,
    });
  }
  if (segments.length) return { provider: "Air Premia", reference, segments };
}

// Chase separates the agency trip ID from the airline confirmation and
// sometimes puts tomorrow's arrival date in parentheses before both clocks.
function chase(body: string): Itinerary | undefined {
  const reference = body.match(
    /Airline confirmation:\s*([A-Z0-9]{5,12})\b/i,
  )?.[1];
  if (!reference) return;
  const segments: FlightSegment[] = [];
  for (const row of body
    .split("Important flight information")[0]
    .split(/\b(?:Depart|Return)\s*:\s*/)
    .slice(1)) {
    const match = row.match(
      /^(.{1,100}?) (\d\d?:\d\d [aApP][mM]) ([A-Z]{3}) (\d\d?:\d\d [aApP][mM]) ([A-Z]{3}) .{0,90}?\b([A-Z][A-Z0-9]|[0-9][A-Z]) ?(\d{1,4})\b/,
    );
    if (!match) continue;
    const [, heading, from, origin, to, destination, code, number] = match;
    const [departure_date, arrival_date] = dates(heading);
    segments.push({
      origin,
      destination,
      departure_date,
      arrival_date,
      departure_time: times(from)[0],
      arrival_time: times(to)[0],
      flight_number: code + number,
      airline: carriers[code],
      cabin: row.match(
        /Fare:\s*((?:Premium )?Economy(?: Standard| Flex| Lite)?|Business|First)\b/i,
      )?.[1],
    });
  }
  if (segments.length) return { provider: "Chase Travel", reference, segments };
}

// Exact unique large-airport names from OurAirports (scheduled service).
// Do not infer a specific airport from a city with multiple airports.
function airport(value: string) {
  const name = value
    .replace(/\s+(?:T|Terminal ?)\d+[a-z]?$/i, "")
    .trim()
    .toLowerCase();
  if (Object.hasOwn(airportNames, name))
    return (airportNames as Record<string, string>)[name];
}

function tripCom(body: string): Itinerary | undefined {
  const reference = body.match(
    /Airline Booking Reference \(PNR\):\s*([A-Z0-9]{5,12})\b/i,
  )?.[1];
  const segments: FlightSegment[] = [];
  // Summary emails spell out airports. The confirmation instead places
  // the carrier between two airport codes and contains passenger birth
  // dates below the route. Only parse within the timetable.
  const timetable = body.split(
    /Passenger Name|View policies|\(First name\)/,
  )[0];
  for (const match of timetable.matchAll(
    /\b([A-Z0-9]{2})(\d{1,4})\s*\(([^()]{1,40})\) Depart(?:ing|ure):\s*(\d\d?:\d\d(?: [AP]M)?), ([a-zA-Z]+ \d{1,2}, \d{4}), (.{2,100}?) Arrival:\s*(\d\d?:\d\d(?: [AP]M)?), ([a-zA-Z]+ \d{1,2}, \d{4}), (.{2,100}? Airport)(?: |$)/g,
  )) {
    const [
      ,
      code,
      number,
      cabin,
      from,
      depart,
      fromAirport,
      to,
      arrive,
      toAirport,
    ] = match;
    const origin = airport(fromAirport),
      destination = airport(toAirport);
    if (origin && destination)
      segments.push({
        origin,
        destination,
        cabin,
        airline: carriers[code],
        flight_number: code + number,
        departure_date: dates(depart)[0],
        arrival_date: dates(arrive)[0],
        departure_time: times(from)[0],
        arrival_time: times(to)[0],
      });
  }
  if (!segments.length && reference) {
    for (const match of timetable.matchAll(
      /\| ([A-Za-z]+ \d{1,2}, \d{4}) .{0,85}?(\d\d?:\d\d) ([A-Z]{3}) .{1,120}?\b([A-Z0-9]{2})(\d{1,4}) \| ([\w ]{1,40}) \|.{0,100}? (\d\d?:\d\d) ([A-Z]{3})\b/g,
    )) {
      const [, depart, from, origin, code, number, cabin, to, destination] =
        match;
      segments.push({
        origin,
        destination,
        cabin,
        airline: carriers[code],
        flight_number: code + number,
        departure_date: dates(depart)[0],
        departure_time: times(from)[0],
        arrival_time: times(to)[0],
      });
    }
  }
  if (segments.length) return { provider: "Trip.com", reference, segments };
}

export function providerItinerary(
  subject: string,
  raw: string,
  sender: string,
): Itinerary | undefined {
  const body = raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/전자항공권/.test(subject) && /에어서울 항공편 예매가 완료/.test(body)) {
    const reference = body.match(/예매번호\s*([A-Z0-9]{5,12})\b/)?.[1];
    if (reference) return { provider: "Air Seoul", reference, segments: [] };
  }
  if (/Air Premia/i.test(subject)) return premia(body);
  if (/Chase Travel/i.test(body) && /Airline confirmation:/i.test(body))
    return chase(body);
  if (
    (/Trip\.com/i.test(body) ||
      /@(?:[a-z0-9.-]+\.)?trip\.com>?$/i.test(sender)) &&
    /itinerary|flight booking confirmed/i.test(subject)
  )
    return tripCom(body);
  if (/Priceline/i.test(subject)) {
    const result = pricelineFlight(body);
    if (result) return { provider: "Priceline", ...result };
  }
}
