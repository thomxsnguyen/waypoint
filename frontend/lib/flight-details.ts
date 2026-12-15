import { monthIndex } from "./booking-details";
import type { FlightSegment } from "./types";

type Flight = {
  segments: FlightSegment[];
  reference?: string;
  excluded?: boolean;
  cancelled?: boolean;
  total?: string;
};

function field(value: unknown, max: number) {
  if (typeof value !== "string" && typeof value !== "number") return;
  const text = String(value).trim();
  if (text && text.length <= max && !/[\p{Cc}<>]/u.test(text)) return text;
}

function referenceCode(value: unknown) {
  const code = field(value, 24)?.toUpperCase();
  if (
    code &&
    /^[A-Z0-9-]{5,24}$/.test(code) &&
    !/^(?:PENDING|UNKNOWN|UNAVAILABLE|CONFIRMED|NUMBER|DETAILS|RECEIPT|EMAIL|FLIGHT)$/.test(
      code,
    )
  )
    return code;
}

function dateOnly(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month, day));
  if (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month &&
    date.getUTCDate() === day
  )
    return date.toISOString().slice(0, 10);
}

// Each endpoint uses its own airport's local wall clock. Never convert to
// the browser's time zone, even when the email includes a UTC offset.
function localTime(value: unknown) {
  const iso = field(value, 50)?.match(
    /^(\d{4})-(\d\d)-(\d\d)(?:T((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/i,
  );
  if (!iso) return {};
  const date = dateOnly(+iso[1], +iso[2] - 1, +iso[3]);
  const offset = iso[5]?.toUpperCase().replace(/^([+-]\d\d)(\d\d)$/, "$1:$2");
  return date
    ? {
        date,
        time: iso[4],
        offset:
          offset && /^(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(offset)
            ? offset
            : undefined,
      }
    : {};
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function iata(value: unknown) {
  const code = field(record(value).iataCode ?? value, 3)?.toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) return code;
}

function names(values: unknown[]) {
  const unique = new Set<string>();
  for (const value of values) {
    const name = field(record(value).name ?? value, 120);
    if (name && /^[\p{L}][\p{L}\p{M} '.’/-]+$/u.test(name)) unique.add(name);
  }
  if (unique.size && unique.size <= 50) return [...unique];
}

// A labelled passenger list may cover every leg of a single confirmation.
// Never parse birthdays, ticket numbers, account details or loose prose.
function listedPassengers(text: string) {
  return names(
    [
      ...text.matchAll(
        /^[ \t]*(?:passengers?|travell?ers?|pasajeros?)(?: names?)?[ \t]*:[ \t]*([^\r\n]+)/gim,
      ),
    ].flatMap((m) => m[1].split(/[,;&]/)),
  );
}

// Scope labelled names to the corresponding flight number. A single header
// list above the whole timetable applies to every leg. Where boundaries
// are ambiguous leave the individual assignments blank for manual review.
export function assignPassengers(text: string, legs: FlightSegment[]) {
  const passengers = listedPassengers(text);
  if (!legs.length) return passengers;
  if (!passengers) return;
  if (legs.length === 1) {
    legs[0].passengers ??= passengers;
    return;
  }
  const numbers = [...text.matchAll(/\b([A-Z0-9]{2})[ -]?(\d{1,4})\b/g)].filter(
    (match) => legs.some((leg) => leg.flight_number === match[1] + match[2]),
  );
  if (
    numbers.length !== legs.length ||
    numbers.some((m, i) => legs[i].flight_number !== m[1] + m[2])
  )
    return;
  const above = listedPassengers(text.slice(0, numbers[0].index));
  const within = numbers.map((m, i) =>
    listedPassengers(text.slice(m.index, numbers[i + 1]?.index)),
  );
  if (above && within.some(Boolean)) return;
  for (const [i, leg] of legs.entries()) leg.passengers ??= above ?? within[i];
}

function fromSchema(
  flight: Record<string, unknown>,
  reservation: Record<string, unknown>,
): FlightSegment | undefined {
  const origin = iata(flight.departureAirport);
  const destination = iata(flight.arrivalAirport);
  if (!origin || !destination || origin === destination) return;
  const carrier = flight.airline ?? flight.provider;
  const prefix = field(record(carrier).iataCode, 2)?.toUpperCase();
  const number = field(flight.flightNumber, 16)
    ?.replace(/\s+/g, "")
    .toUpperCase();
  const departure = localTime(flight.departureTime);
  const arrival = localTime(flight.arrivalTime);
  const cabin = reservation.airplaneSeatClass ?? reservation.seatingType;
  return {
    origin,
    destination,
    airline: field(record(carrier).name ?? carrier, 200),
    flight_number:
      number &&
      /^\d{1,4}$/.test(number) &&
      prefix &&
      /^[A-Z0-9]{2}$/.test(prefix)
        ? prefix + number
        : number,
    departure_date: departure.date,
    departure_time: departure.time,
    departure_offset: departure.offset,
    arrival_date: arrival.date,
    arrival_time: arrival.time,
    arrival_offset: arrival.offset,
    passengers: names(array(reservation.underName ?? reservation.passenger)),
    cabin: field(record(cabin).name ?? cabin, 80),
    seat: field(reservation.airplaneSeat ?? reservation.seatNumber, 32),
  };
}

// Multiple passengers can have separate schema records for the same leg.
// Different confirmation codes must never share fields.
export function structuredGroups(scripts: string[]) {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const script of scripts) {
    let json: unknown;
    try {
      json = JSON.parse(script);
    } catch {
      // An unrelated malformed script must not hide the rest of the email.
      continue;
    }
    for (const item of array(record(json)["@graph"] ?? json)) {
      const reservation = record(item);
      if (
        !array(reservation["@type"]).some(
          (t) => typeof t === "string" && /(?:^|\/)FlightReservation$/.test(t),
        )
      )
        continue;
      const code =
        referenceCode(
          reservation.reservationNumber ?? reservation.bookingReference,
        ) ?? "";
      if (!groups.has(code)) groups.set(code, []);
      groups.get(code)!.push(reservation);
    }
  }
  return groups;
}

function structuredFlight(scripts: string[]): Flight | undefined {
  const groups = structuredGroups(scripts);
  if (groups.size > 1) return { segments: [] };
  for (const [code, records] of groups) {
    const reference = code || undefined;
    const segments: FlightSegment[] = [];
    const totals = new Set<string>();
    for (const reservation of records) {
      const status = field(reservation.reservationStatus, 120);
      if (status && !/(?:^|\/)(?:Reservation)?Confirmed$/i.test(status))
        return {
          segments: [],
          reference,
          excluded: true,
          cancelled: records.every((item) =>
            /(?:^|\/)(?:Reservation)?Cancelled$/i.test(
              field(item.reservationStatus, 120) ?? "",
            ),
          ),
        };
      const currency = field(reservation.priceCurrency, 3);
      const amount = field(reservation.totalPrice, 32);
      if (
        currency &&
        /^[A-Z]{3}$/.test(currency) &&
        amount &&
        /^\d+(?:\.\d{1,2})?$/.test(amount)
      )
        totals.add(currency + " " + amount);
      for (const value of array(reservation.reservationFor)) {
        const segment = fromSchema(record(value), reservation);
        if (segment) segments.push(segment);
      }
    }
    if (segments.length)
      return {
        segments,
        reference,
        total: totals.size === 1 ? [...totals][0] : undefined,
      };
  }
}

export function dates(text: string) {
  const result: (string | undefined)[] = [];
  const pattern =
    /\b(?:(\d{4})-(\d\d)-(\d\d)|([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})|(\d{1,2})[ -]?([A-Za-z]{3,9})[ -]?(\d{4}))\b/g;
  for (const m of text.matchAll(pattern)) {
    if (m[1]) result.push(dateOnly(+m[1], +m[2] - 1, +m[3]));
    else {
      const month = monthIndex(m[4] || m[8]);
      if (month >= 0)
        result.push(dateOnly(+(m[6] || m[9]), month, +(m[5] || m[7])));
    }
  }
  return result;
}

export function times(text: string) {
  const result = [];
  const pattern =
    /\b(\d{1,2})(?::([0-5]\d)\s*([ap]\.?m\.?)?|\s*([ap]\.?m\.?))\b/gi;
  for (const m of text.matchAll(pattern)) {
    const hour = +m[1];
    const ampm = (m[3] || m[4])?.toLowerCase();
    if (ampm ? hour < 1 || hour > 12 : hour > 23) continue;
    const local = ampm ? (hour % 12) + (ampm.startsWith("p") ? 12 : 0) : hour;
    result.push(String(local).padStart(2, "0") + ":" + (m[2] ?? "00"));
  }
  return result;
}

export const carriers: Record<string, string> = {
  UA: "United Airlines",
  KE: "Korean Air",
  YP: "Air Premia",
  RS: "Air Seoul",
  OZ: "Asiana Airlines",
  CX: "Cathay Pacific",
  HA: "Hawaiian Airlines",
  AA: "American Airlines",
  DL: "Delta Air Lines",
  AS: "Alaska Airlines",
  WN: "Southwest Airlines",
  B6: "JetBlue",
  NK: "Spirit Airlines",
  AC: "Air Canada",
  BA: "British Airways",
  AF: "Air France",
  LH: "Lufthansa",
  JL: "Japan Airlines",
  NH: "All Nippon Airways",
  SQ: "Singapore Airlines",
  F9: "Frontier Airlines",
  KL: "KLM",
  EK: "Emirates",
  QR: "Qatar Airways",
  VN: "Vietnam Airlines",
  BR: "EVA Air",
  CI: "China Airlines",
  TK: "Turkish Airlines",
  QF: "Qantas",
  FR: "Ryanair",
  U2: "easyJet",
  AK: "AirAsia",
  VJ: "VietJet Air",
};

function route(block: string) {
  const pair = block.match(
    /\b([A-Z]{3})\b\)?\s*(?:→|[-–—]>?|\b(?:to|TO)\b)\s*(?:[\p{L} .,'-]{1,60}\()?([A-Z]{3})\b/u,
  );
  if (pair) return [pair[1], pair[2]];
  // Timetables also print the airports in separate departure and arrival
  // cells. Require two unambiguous codes, avoiding day names and prices.
  const codes = (block.match(/\b[A-Z]{3}\b/g) ?? []).filter(
    (code) =>
      !/^(?:MON|TUE|WED|THU|FRI|SAT|SUN|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|USD|CAD|EUR|GBP|PNR|DEP|ARR|PST|PDT|EST|EDT|CST|CDT|MST|MDT|UTC|GMT|JST|AND|THE|FOR|YOU)$/i.test(
        code,
      ),
  );
  if (
    codes.length === 2 &&
    (/\b(?:arriv(?:e|es|ing|al)|to)\b/i.test(block) || times(block).length >= 2)
  )
    return codes;
}

function fromText(text: string): Flight {
  if (/\b(?:price|fare) (?:alerts?|drops?)\b/i.test(text.split("\n", 1)[0]))
    return { segments: [] };
  const body = text
    .replace(/\s+/g, " ")
    .replace(
      /\b(United(?: Airlines)?|American Airlines|Delta(?: Air Lines)?|Alaska Airlines|Southwest(?: Airlines)?|JetBlue|Spirit Airlines) (?:flight )?#?(\d{1,4})\b(?!:)/gi,
      (original, name: string, number: string) => {
        const code = Object.keys(carriers).find((key) =>
          carriers[key].toLowerCase().startsWith(name.toLowerCase()),
        );
        return code ? code + number : original;
      },
    );
  const references = new Set(
    [
      ...body.matchAll(
        /\b(?:(?:confirmation|booking)(?=[:#]| #)|confirmation (?:code|number|no\.?)|record locator|PNR|booking (?:reference|code|number))[: #]+([A-Z0-9-]{5,24})\b/gi,
      ),
    ]
      .map((m) => referenceCode(m[1]))
      .filter(Boolean),
  );
  if (references.size > 1) return { segments: [] };
  const [reference] = references;
  const numbers = [
    ...body.matchAll(
      /\b((?:[A-Z][A-Z0-9]|[0-9][A-Z]))[ -]?(\d{1,4})(?!:\d)\b/g,
    ),
  ].filter(
    (m) =>
      m[0] !== reference &&
      !/^(?:AM|PM|TO|ON|AT|IN|IS|BY|OF|ID|NO|CA|NY|TX)$/.test(m[1]),
  );
  // A date heading just before a flight belongs to the upcoming flight,
  // not the arrival date of the preceding leg.
  const starts = numbers.map(({ index }) => {
    const heading = body
      .slice(Math.max(0, index - 45), index)
      .match(
        /(?:\d{4}-\d\d-\d\d|[a-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2} [a-z]{3,9} \d{4})[\s|•-]*$/i,
      )?.[0];
    return index - (heading?.length ?? 0);
  });
  if (
    !numbers.length &&
    /\b(?:flight|boarding pass)\b/i.test(body) &&
    /\bdepart(?:ure|s|ing)?\b/i.test(body) &&
    /\barriv(?:e|es|ing|al)\b/i.test(body)
  )
    starts.push(0);
  const segments: FlightSegment[] = [];
  for (const [i, start] of starts.entries()) {
    const number = numbers[i];
    const block = body.slice(
      start,
      Math.min(start + 600, starts[i + 1] ?? body.length),
    );
    const endpoints =
      route(block) ??
      (numbers.length === 1 &&
        route(body.slice(Math.max(0, start - 80), start)));
    if (!endpoints || endpoints[0] === endpoints[1]) continue;
    const [origin, destination] = endpoints;
    const arrivalAt = block.search(/\barriv(?:e|es|ing|al)\b/i);
    const [departure, arrival] =
      arrivalAt >= 0
        ? [block.slice(0, arrivalAt), block.slice(arrivalAt)]
        : [block, ""];
    const [departure_date, arrival_date] = dates(departure);
    const [departure_time, arrival_time] = times(departure);
    if (!departure_date && !departure_time && !reference) continue;
    segments.push({
      origin,
      destination,
      airline: number && carriers[number[1]],
      flight_number: number && number[1] + number[2],
      departure_date,
      arrival_date: arrival ? dates(arrival)[0] : arrival_date,
      departure_time,
      arrival_time: arrival ? times(arrival)[0] : arrival_time,
      cabin: block.match(
        /\b(?:cabin|class)[: ]+(premium economy|basic economy|economy(?: plus)?|business(?: class)?|first(?: class)?|main cabin|coach)\b/i,
      )?.[1],
      seat: block
        .match(/\bseat(?: assignment| number)?[: #]+(\d{1,3}[A-Z])\b/i)?.[1]
        .toUpperCase(),
    });
  }
  return { segments, reference };
}

export function extractFlight(text: string, jsonLD: string[] = []): Flight {
  const flight = structuredFlight(jsonLD) ?? fromText(text);
  if (flight.excluded) return flight;
  const { segments, reference } = flight;
  // MIME alternatives and per-passenger confirmations can repeat each leg.
  const legs = new Map<string, FlightSegment>();
  for (const segment of segments) {
    const key = [
      segment.origin,
      segment.destination,
      segment.flight_number,
      segment.departure_date,
      segment.departure_time,
    ].join("/");
    const prior = legs.get(key);
    if (!prior) legs.set(key, segment);
    else if (segment.passengers)
      prior.passengers = names([
        ...(prior.passengers ?? []),
        ...segment.passengers,
      ]);
    if (legs.size > 24) return { segments: [] };
  }
  return { segments: [...legs.values()], reference, total: flight.total };
}
