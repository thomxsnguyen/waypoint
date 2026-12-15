import { airportCodes } from "./airport-search";
import { confirmationParts, normalizedConfirmation } from "./confirmation-text";
import { flightTitle, sharesFlight } from "./flight-bookings";
import {
  dates,
  extractFlight,
  times,
  assignPassengers,
  structuredGroups,
} from "./flight-details";
import {
  airlineDomains,
  airlineQuery,
  airlineSender,
  providerItinerary,
} from "./flight-providers";
import { getGmail } from "./gmail-reader";
import { extractDetails, monthIndex } from "./booking-details";
import { providerQuery, staySender } from "./stay-providers";
import type { Organizer } from "./types";

export type Booking = Organizer["reservations"][number] & {
  // Only used in memory to recognize the old default title on refresh.
  originalSubject?: string;
  // In-memory review evidence only. Never send message metadata to the API.
  change?: "cancelled" | "rescheduled";
};
export const kinds = [
  "Flight",
  "Hotel",
  "Airbnb",
  "Car rental",
  "Restaurant",
  "Activity",
  "Other",
];
export const clientId = process.env.NEXT_PUBLIC_GMAIL_CLIENT_ID;
type Grant = { access_token: string; expires_in: number };
type Identity = {
  accounts: {
    oauth2: {
      initTokenClient(options: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback: (grant: Grant) => void;
        error_callback: () => void;
      }): { requestAccessToken(): void };
    };
  };
};

export function authorize() {
  return new Promise<Grant>((resolve, reject) => {
    const google = (window as unknown as { google?: Identity }).google;
    const fail = () =>
      reject(
        new Error(
          "Gmail wasn’t connected. Allow pop-ups and read access to try again.",
        ),
      );
    if (!clientId || !google?.accounts?.oauth2) return fail();
    google.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/gmail.readonly",
        include_granted_scopes: false,
        callback: (grant) => (grant.access_token ? resolve(grant) : fail()),
        error_callback: fail,
      })
      .requestAccessToken();
  });
}

type MailPart = {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: MailPart[];
};
type Message = {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: MailPart;
};

function mailText(
  part: MailPart | undefined,
  links: string[],
  jsonLD: string[],
): string {
  if (!part || part.filename) return "";
  if (part.parts)
    return part.parts.map((child) => mailText(child, links, jsonLD)).join("\n");
  if (
    !part.body?.data ||
    !["text/plain", "text/html"].includes(part.mimeType ?? "")
  )
    return "";
  try {
    const raw = atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
    const decoded = new TextDecoder().decode(
      Uint8Array.from(raw, (c) => c.charCodeAt(0)),
    );
    if (part.mimeType === "text/plain") {
      links.push(...(decoded.match(/https:\/\/[^\s<>"]+/g) ?? []));
      return decoded;
    }
    // Keep email markup inert. Never render remote images or run email scripts.
    const template = document.createElement("template");
    template.innerHTML = decoded;
    for (const script of template.content.querySelectorAll(
      'script[type="application/ld+json" i]',
    )) {
      if (script.textContent) jsonLD.push(script.textContent);
    }
    for (const a of template.content.querySelectorAll("a[href]")) {
      if (!/cancel|review|change|modify|delete/i.test(a.textContent ?? ""))
        links.push(a.getAttribute("href") ?? "");
    }
    template.content
      .querySelectorAll("script,style,head")
      .forEach((node) => node.remove());
    template.content
      .querySelectorAll("br, p, div, td, th, tr, li, h1, h2, h3")
      .forEach((node) => node.after("\n"));
    const walker = document.createTreeWalker(
      template.content,
      NodeFilter.SHOW_TEXT,
    );
    const words: string[] = [];
    while (walker.nextNode()) words.push(walker.currentNode.textContent ?? "");
    return words.join(" ");
  } catch {
    return "";
  }
}

// A named month is unambiguous in either order. Do not infer the locale
// of a numeric day/month pair or search beyond the labelled field.
function labeledDate(
  body: string,
  field: "arrival" | "checkout" | "meal" = "arrival",
) {
  const pattern =
    /\b(check[ -]?in|check[ -]?out|arrival|departure|departing|pick[ -]?up|reservation date)(?: date)?\b[:\s,–-]*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?([a-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d\d-\d\d|\d{1,2}[ -][a-z]{3,9}[ -]\d{4})\b/gi;
  for (const [, label, value] of body.matchAll(pattern)) {
    if (/out$/i.test(label) !== (field === "checkout")) continue;
    if (/^reservation/i.test(label) !== (field === "meal")) continue;
    const date = dates(value)[0];
    if (date) return { label, date };
  }
}

function arrivalDate(
  subject: string,
  snippet: string,
  body: string,
  received?: string,
) {
  const range = subject.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\s+(\d{1,2})\s*[-–—]\s*\d{1,2}\b/i,
  );
  const arrival = labeledDate(body);
  if (arrival?.date)
    return {
      date: arrival.date,
      checkIn: /^(?:check|arrival)/i.test(arrival.label),
    };
  const explicit = findDate(subject);
  if (explicit) return { date: explicit };
  if (!range)
    return {
      date:
        findDate(snippet) ||
        findDate(
          body.match(
            /\b[a-z]+\s+\d{1,2}\s*[-–—]\s*\d{1,2},?\s+\d{4}\b/i,
          )?.[0] ?? "",
        ),
    };
  const day = range[1].slice(0, 3) + " " + range[2];
  const fullDates =
    (snippet + " " + body).match(
      /\b(?:\d{4}-\d\d-\d\d|[a-z]+\s+\d{1,2}(?:\s*[-–—]\s*\d{1,2})?,?\s+\d{4})\b/gi,
    ) ?? [];
  for (const raw of fullDates) {
    const date = findDate(raw);
    if (date && date === findDate(day + " " + date.slice(0, 4)))
      return { date };
  }
  // A host reply may mention only Nov 20–22. Suggest the next occurrence
  // relative to the message, allowing for replies shortly after arrival.
  const sent = Number(received);
  if (!Number.isFinite(sent)) return { date: "" };
  const year = new Date(sent).getUTCFullYear();
  for (const y of [year - 1, year, year + 1]) {
    const date = findDate(day + " " + y);
    if (date && Date.parse(date) >= sent - 14 * 86400000)
      return { date, inferred: true };
  }
  return { date: "" };
}
function otherTravel(text: string) {
  if (/\b(flights?|boarding pass)\b/i.test(text)) return "Flight";
  if (/\b(rental car|car rental|rent.a.car|hertz|avis)\b/i.test(text))
    return "Car rental";
  if (/\b(restaurant|opentable|resy|table for)\b/i.test(text))
    return "Restaurant";
  if (
    /\b(tickets?|activity|tour|museum|excursion|(?:ski|lift) pass|ski rental|guided hike)\b/i.test(
      text,
    )
  )
    return "Activity";
}

const stayWords =
  /\b(hotels?|hostel|lodging|resort|your (?:upcoming )?stay|accommodations?|your room|room type|room reservation|vacation rental|campsite|campground|glamping|cabin|marriott|hilton|hyatt|holiday inn|hampton inn|vacasa|vrbo|agoda)\b/i;

function classify(
  subject: string,
  text: string,
  body: string,
  sender: string,
  site: ReturnType<typeof staySender>,
  datedStay: boolean,
) {
  // A flight confirmation may mention hotel offers or online check-in.
  const primary = otherTravel(subject);
  if (primary) return primary;
  if (site?.name === "Airbnb" || /\bairbnb\b/i.test(datedStay ? text : subject))
    return "Airbnb";
  if (datedStay || stayWords.test(subject)) return "Hotel";
  const preview = otherTravel(text);
  if (preview) return preview;
  if (/\bairbnb\b/i.test(text)) return "Airbnb";
  if (stayWords.test(text)) return "Hotel";

  // A portal, bank or airline domain alone says nothing about the product.
  // Look for reservation fields, not generic travel terms in email footers.
  const lodging =
    /\b(?:hotel (?:name|address|confirmation|reservation|booking)|room type|stay details|property address|campsite|campground|accommodation details)\b/i.test(
      body,
    ) ||
    (/\bcheck[ -]?in\b/i.test(body) && /\bcheck[ -]?out\b/i.test(body));
  if (lodging) return "Hotel";
  if (
    site?.specialist &&
    /\b(?:reservation|booking|check[ -]?in|arrival instructions|stay)\b/i.test(
      text + " " + body,
    )
  )
    return "Hotel";
  const product =
    (site ||
      /\b(?:flight (?:number|[a-z]{2}\s?\d+)|departure time|table for|rental car|car rental|ticket holder|tour date|lift ticket|ski rental)\b/i.test(
        body,
      )) &&
    otherTravel(body);
  if (product) return product;
  if (site?.name === "Booking.com" && /\breservation\b/i.test(text))
    return "Hotel";
  if (!site && /\b(?:check[ -]?in|booking\.com)\b/i.test(text)) return "Hotel";
  if (/\bairlines?\b/i.test(sender + " " + text)) return "Flight";
  return otherTravel(sender) ?? "Other";
}

function findDate(text: string) {
  // A trailing year describes the end of a range, including Dec 31 – Jan 2.
  const dates =
    /\b(?:(\d{4})-(\d\d)-(\d\d)|([a-z]{3,9})\.?\s+(\d{1,2})(?:\s*[-–—]\s*(?:([a-z]{3,9})\.?\s+)?\d{1,2})?,?\s+(\d{4}))\b/gi;
  for (const [
    ,
    isoYear,
    isoMonth,
    isoDay,
    start,
    day,
    end,
    year,
  ] of text.matchAll(dates)) {
    const m = isoYear ? Number(isoMonth) - 1 : monthIndex(start);
    const d = Number(isoDay ?? day);
    const y = Number(isoYear ?? year) - (end && monthIndex(end) < m ? 1 : 0);
    // Date.UTC rolls Feb 30 into March. Keep an invalid date pending for review.
    const candidate = new Date(Date.UTC(y, m, d));
    if (
      candidate.getUTCFullYear() === y &&
      candidate.getUTCMonth() === m &&
      candidate.getUTCDate() === d
    )
      return candidate.toISOString().slice(0, 10);
  }
  return "";
}

// Keep the default Gmail query compact. Reservation subjects and stay
// fields also find providers outside this set, including forwarded emails.
const frequentSenders = [
  "airbnb.com",
  "booking.com",
  "vrbo.com",
  "expedia.com",
  "hotels.com",
  "agoda.com",
  "trip.com",
  "priceline.com",
  "marriott.com",
  "hilton.com",
  "hyatt.com",
  "ihg.com",
  "vacasa.com",
  "hipcamp.com",
  "reserveamerica.com",
  "hostelworld.com",
  "wyndhamhotels.com",
  "fourseasons.com",
];
const stays = [
  ...frequentSenders.map((domain) => "from:" + domain),
  "hôtel",
  "alojamiento",
  "unterkunft",
  "subject:reservation",
  "subject:booking",
  '"check-in"',
  '"room type"',
  '"property address"',
  "hotel",
  "hostel",
  "campground",
  "campsite",
  "subject:stay",
  "subject:hotel",
  'subject:"check-in"',
  'subject:"check in"',
  'subject:"arrival instructions"',
  'subject:"your accommodation"',
];
const flights = [
  "flight",
  "vuelo",
  "vol",
  "flug",
  "flights",
  "airline",
  "airlines",
  "airport",
  '"boarding pass"',
  '"e-ticket"',
  '"record locator"',
  "PNR",
  ...airlineDomains.map((domain) => "from:" + domain),
];
const travel = [
  ...stays,
  "airbnb",
  "vrbo",
  "lodging",
  "resort",
  ...flights,
  "train",
  "rail",
  "ferry",
  "cruise",
  "bus",
  "restaurant",
  "tour",
  "museum",
  "attraction",
  "excursion",
  "activity",
  "itinerary",
  '"car rental"',
  '"rental car"',
  '"your trip"',
  '"your stay"',
  ...[
    "opentable.com",
    "resy.com",
    "getyourguide.com",
    "viator.com",
    "amtrak.com",
    "hertz.com",
    "enterprise.com",
  ].map((domain) => "from:" + domain),
];
// Keep flight searches independent of stay signals like “check-out”,
// which also match newsletters, job alerts and unrelated shopping mail.
const flightSignals = [
  "subject:cancelled",
  "subject:canceled",
  "subject:cancellation",
  "subject:rescheduled",
  'subject:"schedule change"',
  'subject:"flight update"',
  "subject:vuelo",
  "subject:vol",
  "subject:flug",
  "subject:reserva",
  "subject:réservation",
  "subject:buchung",
  "subject:itinerary",
  'subject:"flight booking"',
  'subject:"flight receipt"',
  'subject:"flight ticket"',
  'subject:"flight booked"',
  'subject:"flight details"',
  "subject:confirmation",
  "subject:confirmed",
  "subject:reservation",
  'subject:"boarding pass"',
  'subject:"e-ticket"',
  'subject:"ticket receipt"',
  "subject:eticket",
  "subject:전자항공권",
  '"airline booking reference"',
  '"record locator"',
  '"PNR"',
  '"ticket number"',
];
const bookingSignals = [
  "reservation",
  "cancelled",
  "canceled",
  "cancellation",
  "rescheduled",
  "updated",
  '\"schedule change\"',
  "reserva",
  "réservation",
  "buchung",
  "booking",
  "전자항공권",
  "confirmed",
  "booked",
  "confirmation",
  "itinerary",
  '"boarding pass"',
  '"your stay"',
  '"your tickets"',
  '"your trip"',
  '"check-in"',
  '"arrival instructions"',
  '"e-ticket"',
  '"ticket receipt"',
].map((term) => "subject:" + term);

// Quote place names as Gmail text, never as user-supplied search operators.
// The trip's other stops cover multi-city itineraries. Local aliases also
// cover nearby stays that use a different postal town.
export function tripPlaces(destination: string, stops: string[]) {
  const names = new Map<string, string>();
  function add(place: string) {
    const cleaned = place.match(/[\p{L}\p{N}]+/gu)?.join(" ");
    if (cleaned) names.set(cleaned.toLowerCase(), cleaned);
  }
  for (const place of [destination, ...stops]) {
    const city = place.split(",")[0].trim();
    add(city || place);
    if (/^mammoth(?: lakes)?$/i.test(city)) {
      add("Mammoth Lakes");
      add("Mammoth");
      add("June Lake");
    }
  }
  return Array.from(names.values());
}

export function isBookingCode(keyword: string) {
  return /^(?=.*\d)[a-z0-9-]{5,24}$/i.test(keyword);
}

async function bookingQuery({
  keyword,
  staysOnly,
  flightsOnly,
  places,
}: Options) {
  // An explicit confirmation code can locate a generic receipt even if
  // Gmail categorized it as a promotion. Still validate the email locally.
  if (isBookingCode(keyword)) return '"' + keyword + '"';
  const provider =
    (flightsOnly && airlineQuery(keyword)) || providerQuery(keyword);
  const terms = flightsOnly ? flights : staysOnly ? stays : travel;
  const locations = places?.length
    ? [...places, ...(await airportCodes(places))]
    : [];
  const words = keyword.match(/[\p{L}\p{N}-]+/gu) ?? [];
  const filters = [
    ...(locations.length
      ? ["{" + locations.map((name) => '"' + name + '"').join(" ") + "}"]
      : []),
    ...(provider ? [provider] : words.map((word) => '"' + word + '"')),
    ...(!places?.length && (!provider || flightsOnly)
      ? ["{" + terms.join(" ") + "}"]
      : []),
    flightsOnly
      ? "{" + flightSignals.join(" ") + "}"
      : "{" +
        bookingSignals.join(" ") +
        ' "confirmation code" "confirmation number" "booking reference" "booking ID" "reservation number" "record locator" "PNR" "ticket number" "trip ID" "check-out"' +
        (places?.length
          ? ' "check-in" "reservation confirmed" "pickup time" "rental agreement" "lift ticket" "ski pass" "ticket holder" subject:tickets subject:voucher'
          : "") +
        "}",
    '-category:promotions -subject:newsletter -subject:deals -subject:survey -subject:feedback -subject:"would you recommend" -subject:"rate your" -subject:"price drops"',
  ];
  return filters.join(" ");
}

// Only skip mail we can rule out from its subject alone. A generic subject
// like "Welcome" can still have real check-in and check-out dates in the body.
function skipSubject(subject: string) {
  subject = subject.replace(
    /\b(?:(?:free|flexible) cancellation|cancellation (?:policy|terms|fees?))\b/gi,
    "",
  );
  return (
    !subject ||
    /\b(?:your flight is approaching|your flight departs soon|online check-in now open|important information for your flight|payment successful|track flight status)\b/i.test(
      subject,
    ) ||
    /\b(cancelled|canceled|verification code|password reset|cancellation|deals?|newsletter|sale|promo code|save up to|price (alerts?|drops?)|fare (alerts?|drops?|sales?)|flight deals?|miles offer|book now|special offers?|bonus points|password|sign.in|transfer confirmation|account confirmation|membership confirmation|subscription confirmation|appointment reminder|applying|score changed|would you recommend|how was your|rate your|review your|leave a review|write a review|share your experience|feedback|survey|tell us about your|review reminder)\b|%\s*off/i.test(
      subject,
    )
  );
}

// Gmail can match travel words in footers. Require independent evidence
// from the subject, sender and booking fields before offering an import.
function bookingKind(
  subject: string,
  sender: string,
  text: string,
  body: string,
  evidence: { reference: string; datedStay: boolean; hasFlight: boolean },
) {
  const { reference, datedStay } = evidence;
  if (
    skipSubject(subject) ||
    (!datedStay &&
      /\b(order|payment) confirmation\b/i.test(subject) &&
      !(
        reference &&
        /\b(museums?|lift tickets?|ski pass(?:es)?|flights?|tours?|excursions?)\b/i.test(
          subject,
        )
      )) ||
    /\b(verification code|password reset|cancell?ed)\b/i.test(
      text.replace(
        /\bif (?:(?:your|this) (?:booking|reservation|stay|flight) is |you )?cancell?ed\b/gi,
        "",
      ),
    ) ||
    (/\bonline activity confirmation\b/i.test(subject) &&
      !/\b(?:tour date|ticket holder|lift tickets?|ski pass(?:es)?|excursion|meeting point)\b/i.test(
        text + " " + body,
      ))
  )
    return;
  if (evidence.hasFlight && !datedStay) return { kind: "Flight" };
  const site = staySender(sender);
  const kind = classify(subject, text, body, sender, site, datedStay);
  const lodging = kind === "Airbnb" || kind === "Hotel";
  const travelContext =
    kind !== "Other" ||
    (reference &&
      /\b(?:reservation|booking) (?:is )?confirmed\b/i.test(subject)) ||
    /\b(train|rail|amtrak|cruise|ferry|bus|expedia|priceline|itinerary|your trip|your stay|accommodation|lodge|resort|vacasa|travel)\b/i.test(
      sender + " " + text,
    );
  if (!travelContext) return;
  const confirmed =
    /\b(confirmed|confirmation|boarding pass|e-ticket|ticket receipt|your (?:flight |travel )?itinerary|your tickets|your (?:hotel |flight )?(?:reservation|booking)|reservation for|booking for)\b/i.test(
      subject,
    );
  const details =
    /\b(booking confirmed|reservation confirmed|(?:booking|reservation|trip|flight|stay) is (?:confirmed|booked)|check-in instructions|arrival instructions|boarding pass)\b/i.test(
      text,
    );
  const stay =
    lodging &&
    (datedStay || /\byour (?:upcoming )?stay (at|in|with)\b/i.test(subject));
  if (confirmed || details || stay || reference)
    return { kind, provider: lodging ? site?.name : undefined };
}

export function sameBooking(a: Booking, b: Booking) {
  const code = (v: string) => v.toUpperCase().replace(/[\s-]/g, "");
  const left = code(a.reference),
    right = code(b.reference);
  const differentProviders =
    a.details?.provider &&
    b.details?.provider &&
    a.details.provider !== b.details.provider;
  // Codes can be reused by unrelated hotels. Preserve cross-provider
  // confirmations of the same stay unless their known dates disagree.
  const dated = a.date && b.date && !a.inferred && !b.inferred;
  const title = (v: string) =>
    v
      .normalize("NFKC")
      .trim()
      .replace(/^(?:(?:re|fw|fwd):\s*)+/i, "")
      .replace(/\s+/g, " ")
      .replace(/\s*[-–—−]\s*/g, "-")
      .toLowerCase();
  if (a.kind !== b.kind) {
    // Forwarding can strip the Airbnb sender. Merge a generic stay only
    // when the reference, property name and explicit arrival all agree.
    const generic = a.kind === "Hotel" ? a : b;
    return (
      generic.kind === "Hotel" &&
      (a.kind === "Airbnb" || b.kind === "Airbnb") &&
      !generic.details?.provider &&
      !!left &&
      left === right &&
      !!dated &&
      a.date === b.date &&
      title(a.name) === title(b.name)
    );
  }
  // Older bundled imports can share a source hash across booking kinds.
  if (a.source_hash && a.source_hash === b.source_hash) return true;
  if (left && right) {
    if (left !== right) return false;
    if (
      dated &&
      a.date !== b.date &&
      a.kind === "Hotel" &&
      (!a.details?.provider || !b.details?.provider) &&
      title(a.name) !== title(b.name)
    )
      return false;
    if (!differentProviders || !dated || a.date === b.date) return true;
    // An agency can send the outbound and an airline the return. Require
    // a shared airport before grouping different providers on different days.
    return (
      a.kind === "Flight" &&
      !!a.details?.segments?.some((leg) =>
        b.details?.segments?.some(
          (other) =>
            leg.destination === other.origin ||
            leg.origin === other.destination,
        ),
      )
    );
  }
  if (
    a.kind === "Flight" &&
    (a.details?.segments?.length || b.details?.segments?.length)
  ) {
    // Without a shared locator, a matching flight identifies a service,
    // not a traveler. A boarding pass may cover just one member of a party.
    let shared = false;
    for (const leg of a.details?.segments ?? []) {
      for (const other of b.details?.segments ?? []) {
        if (!sharesFlight([leg], [other])) continue;
        shared = true;
        const first = leg.passengers;
        const second = other.passengers;
        if (!first?.length || !second?.length) continue;
        if (
          !first.every((name) => second.includes(name)) &&
          !second.every((name) => first.includes(name))
        )
          return false;
      }
    }
    return shared;
  }
  if (differentProviders) return false;
  const subject = title(a.name);
  if (subject !== title(b.name)) return false;
  if (dated) return a.date === b.date;
  // A stay range distinguishes repeated host replies even without a year.
  // Never apply this fallback to generic undated subjects.
  return (
    (a.kind === "Airbnb" || a.kind === "Hotel") &&
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}-(?:[a-z]+\.? )?\d{1,2}\b/.test(
      subject,
    )
  );
}

function bookingReference(text: string) {
  const bracket = text.match(
    /\[(?:booking|reservation)\s+#?([a-z0-9-]{5,24})\]/i,
  );
  const labeled = text.match(
    /\b(?:(?:confirmation|booking|reservation)\s*(?:code|number|reference|no\.?|ID)|trip ID|record locator|PNR)[: #]+([a-z0-9-]{5,24})\b/i,
  );
  const numbered = text.match(
    /\b(?:confirmation|booking|reservation)\s*#\s*([a-z0-9-]{5,24})\b/i,
  );
  const code = bracket?.[1] ?? labeled?.[1] ?? numbered?.[1] ?? "";
  return /^(pending|unknown|unavailable|confirmed|number|details|check-?in|check-?out|guests?|address|property)$/i.test(
    code,
  )
    ? ""
    : code;
}

function header(msg: Message, name: string) {
  return (
    msg.payload?.headers
      ?.find((h) => h.name.toLowerCase() === name)
      ?.value.trim() ?? ""
  );
}

async function sourceHash(id: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(id),
  );
  return Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

// Match explicit confirmation fields only. Do not treat the sender, guest,
// postal address or an unlabeled line as the name of the booked place.
export function confirmationName(kind: string, text: string) {
  const label =
    kind === "Hotel" || kind === "Airbnb"
      ? /^(?:hotel|property|accommodation|resort|lodging|listing)(?: name)?\s*(?:[:：]\s*|$)/i
      : kind === "Restaurant"
        ? /^(?:restaurant|venue)(?: name)?\s*(?:[:：]\s*|$)/i
        : kind === "Activity"
          ? /^(?:activity|event|tour|attraction)(?: name)?\s*(?:[:：]\s*|$)/i
          : undefined;
  if (!label) return;
  const lines = text
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const names = new Set<string>();
  for (const [i, line] of lines.entries()) {
    const field = line.match(label);
    if (!field) continue;
    const value = (line.slice(field[0].length) || lines[i + 1] || "")
      .split(
        /(?:[|•;]|\s+(?=(?:check[ -]?(?:in|out)|arrival|departure|(?:hotel |property )?address|guests?|rooms?|confirmation|phone|booking (?:id|reference)|trip id)\b))/i,
      )[0]
      .replace(/[.\s]+$/, "")
      .replace(/\s+/g, " ");
    if (
      value.length < 2 ||
      value.length > 120 ||
      !/\p{L}/u.test(value) ||
      /https?:|@|\b(?:check[ -]?in|confirmation|guest name|trip id)\b|^(?:n\/a|unknown|address|not available)\b/i.test(
        value,
      )
    )
      continue;
    names.add(value);
  }
  if (names.size === 1) return [...names][0];
}

function parseBooking(
  {
    name,
    sender,
    snippet,
    received,
    rawBody,
    links,
    jsonLD,
    source,
  }: {
    name: string;
    sender: string;
    snippet: string;
    received?: string;
    rawBody: string;
    links: string[];
    jsonLD: string[];
    source?: Booking["source"];
  },
  source_hash: string,
): Booking | undefined {
  const text = name + " " + snippet;
  const body = rawBody.replace(/\s+/g, " ").trim();
  const reference = bookingReference(text) || bookingReference(body);
  const { date, inferred, checkIn } = arrivalDate(
    name,
    snippet,
    body,
    received,
  );
  const checkout = labeledDate(body, "checkout")?.date ?? "";
  const datedStay = Boolean(checkIn && checkout > date);
  const flight = extractFlight(
    name + "\n" + (body ? rawBody : snippet),
    jsonLD,
  );
  const cancelled =
    flight.cancelled ||
    /\b(?:flight|booking|stay|trip|reservation|itinerary)(?: [a-z0-9]{2} ?\d{1,4})? (?:is |was |has been )?cancell?ed\b/i.test(
      name,
    ) ||
    /^(?:re: |fw: |fwd: )?(?:(?:your )?(?:flight|booking|hotel|reservation|trip) )?cancellation(?:$|\s+(?:confirmed|notice|confirmation|of|for)\b|[: –-]+#?\d)/i.test(
      name,
    ) ||
    /^cancell?ed\b/i.test(name) ||
    /(?<!\bif )\b(?:your|this) (?:booking|reservation|stay|flight)(?: [a-z0-9]{2} ?\d{1,4})? (?:is|was|has been) cancell?ed\b/i.test(
      snippet + " " + body,
    );
  if (flight.excluded && !flight.cancelled) return;
  if (cancelled) {
    const code = flight.reference || reference;
    if (!code) return;
    const kind =
      flight.cancelled || flight.segments.length
        ? "Flight"
        : classify(name, text, body, sender, staySender(sender), datedStay);
    return {
      name: kind,
      kind,
      date,
      reference: code,
      source_hash,
      change: "cancelled",
    };
  }
  const change =
    /\b(?:rescheduled|schedule change|(?:flight|itinerary|reservation|booking) (?:has (?:been )?)?(?:changed|updated|update)|(?:updated|revised|changed) (?:flight|booking|itinerary|reservation)|new (?:departure|arrival) time)\b/i.test(
      name + " " + body.slice(0, 200),
    )
      ? "rescheduled"
      : undefined;
  const itinerary = providerItinerary(name, rawBody, sender);
  const segments = itinerary?.segments ?? flight.segments;
  if (segments.length > 24) return;
  const match = bookingKind(name, sender, text, body, {
    reference,
    datedStay,
    hasFlight:
      !!itinerary ||
      (segments.length > 0 &&
        Boolean(
          flight.reference ||
          source ||
          reference ||
          jsonLD.length ||
          /\b(?:confirmed|confirmation|boarding pass|e-ticket|itinerary|ticket receipt)\b/i.test(
            name,
          ),
        )),
  });
  if (!match) return;
  const { kind, provider } = match;
  const stay = kind === "Airbnb" || kind === "Hotel";
  const details = extractDetails(body, links, stay);
  if (provider) details.provider = provider;
  if (stay && checkout > date) details.checkout = checkout;
  const mealDate =
    kind === "Restaurant" ? labeledDate(body, "meal")?.date : undefined;
  if (mealDate) {
    const time = body.match(
      /\breservation time\s*:\s*(\d{1,2}(?::\d\d(?:\s*[ap]\.?m\.?)?|\s*[ap]\.?m\.?))\b/i,
    )?.[1];
    if (time) details.arrival_time = times(time)[0];
  }
  const subject =
    name.replace(/^(?:(?:re|fw|fwd):\s*)+/i, "").slice(0, 120) ||
    name.slice(0, 120);
  if (kind === "Flight") {
    details.passengers = assignPassengers(rawBody, segments);
    const agency =
      itinerary?.provider ?? airlineSender(sender) ?? staySender(sender)?.name;
    if (agency) details.provider = agency;
  }
  if (kind === "Flight" && (segments.length || itinerary)) {
    return {
      name: segments.length
        ? flightTitle(segments)
        : details.provider + " e-ticket",
      originalSubject: subject,
      kind,
      date: segments[0]?.departure_date ?? "",
      reference: itinerary
        ? (itinerary.reference ?? "")
        : flight.reference || reference,
      source_hash,
      change,
      source,
      details: {
        ...(details.provider && { provider: details.provider }),
        passengers: details.passengers,
        total: flight.total ?? details.total,
        segments: segments.length ? segments : undefined,
      },
    };
  }
  const title = confirmationName(kind, rawBody);
  return {
    name: title || (source ? provider || kind : subject),
    originalSubject: title ? subject : undefined,
    kind,
    date: mealDate ?? date,
    inferred: mealDate ? undefined : inferred,
    reference,
    source_hash,
    change,
    source,
    details,
  };
}

type Confirmation = {
  subject: string;
  sender: string;
  snippet: string;
  received?: string;
  source?: Booking["source"];
};

// Split before extracting dates and references. A forwarded reservation must
// not inherit the outer message's snippet, dates or link to a different trip.
async function parseDocument(
  input: string,
  hash: string,
  meta: Confirmation,
  links: string[],
  scripts: string[],
) {
  const normalized = normalizedConfirmation(input);
  const groups = structuredGroups(scripts);
  const parts =
    groups.size > 1
      ? [...groups.values()].map((group) => ({
          rawBody: "",
          jsonLD: [JSON.stringify(group)],
        }))
      : (groups.size ? [normalized] : confirmationParts(normalized)).map(
          (rawBody) => ({ rawBody, jsonLD: scripts }),
        );
  const split = parts.length > 1;
  const firstKind = new Map<string, string>();
  const results: Booking[] = [];
  for (const { rawBody, jsonLD } of parts) {
    const subject = rawBody.trim().split("\n", 1)[0].slice(0, 120);
    const name =
      split && jsonLD.length
        ? "Flight itinerary"
        : split || meta.source
          ? subject
          : meta.subject;
    if (!name) continue;
    const item = parseBooking(
      {
        ...meta,
        rawBody,
        name,
        jsonLD,
        links: split ? [] : links,
        snippet: split ? "" : meta.snippet,
      },
      hash,
    );
    if (!item) continue;
    // Keep unstructured pasted text out of saved titles and metadata.
    if (
      meta.source &&
      !item.reference &&
      !item.date &&
      !item.details?.segments?.length
    )
      continue;
    if (split) {
      // Keep existing hashes except when a package reuses one locator
      // for different products, such as a flight plus a hotel.
      const key = item.reference || rawBody;
      if (!firstKind.has(key)) firstKind.set(key, item.kind);
      const suffix = firstKind.get(key) === item.kind ? "" : "/" + item.kind;
      item.source_hash = await sourceHash(hash + "/" + key + suffix);
    }
    results.push(item);
  }
  return results;
}

export async function parseConfirmation(
  input: string,
  source: "paste" | "file",
) {
  const text = input.trim();
  if (text.length > 250000)
    throw new Error("Try a shorter confirmation or one ticket at a time.");
  const links = text.match(/https:\/\/[^\s<>"]+/g) ?? [];
  return parseDocument(
    text,
    await sourceHash("confirmation/" + text),
    {
      subject: "",
      sender: "",
      snippet: "",
      source,
    },
    links,
    [],
  );
}

function parseMail(message: Message, hash: string) {
  const links: string[] = [],
    scripts: string[] = [];
  const body = mailText(message.payload, links, scripts);
  return parseDocument(
    body,
    hash,
    {
      subject: header(message, "subject"),
      sender: header(message, "from"),
      snippet: message.snippet ?? "",
      received: message.internalDate,
    },
    links,
    scripts,
  );
}

// One cursor per query. A successful ID is only marked complete after its
// read finishes, even if another request in the same batch fails.
export class GmailSearch {
  completed = new Set<string>();
  pages = new Set<string>();
  pageToken = "";
  page?: { ids: string[]; next: string };
  screened = 0;
  rejected = 0;
  needsBody = new Set<string>();
}

type Options = {
  keyword: string;
  staysOnly: boolean;
  flightsOnly?: boolean;
  places?: string[];
  cursor?: GmailSearch;
  // Parsed fields only. Never hold raw messages or bodies between searches.
  cache?: Map<string, Booking[]>;
  saved?: Booking[];
  onPause?: (seconds: number) => void;
};

export async function* discover(
  token: string,
  signal: AbortSignal,
  options: Options,
) {
  const query = await bookingQuery(options);
  const cursor = options.cursor ?? new GmailSearch();
  const saved = new Map(options.saved?.map((r) => [r.source_hash, r]));
  const cache = options.cache;
  const get = <T>(id: string, params: Record<string, string>) =>
    getGmail<T>(token, signal, id, params, options.onPause);
  async function read(id: string, screen: boolean) {
    const hash = await sourceHash(id);
    if (saved.has(hash)) return [saved.get(hash)!];
    if (cache?.has(hash)) return cache.get(hash);
    // With large, noisy result sets, screen cheap headers first. Stop
    // screening when fewer than one third are rejected (20 vs 60 units).
    if (
      screen &&
      !cursor.needsBody.has(id) &&
      (cursor.screened < 15 || cursor.rejected * 3 >= cursor.screened)
    ) {
      const meta = await get<Message>(id, {
        format: "metadata",
        fields: "id,payload(headers)",
      });
      cursor.screened++;
      const subject = meta && header(meta, "subject");
      if (
        !subject ||
        (skipSubject(subject) && !/\bcancell?(?:ed|ation)\b/i.test(subject))
      ) {
        cursor.rejected++;
        cache?.set(hash, []);
        return;
      }
      cursor.needsBody.add(id);
    }
    const message = await get<Message>(id, {
      format: "full",
      fields: "id,internalDate,snippet,payload",
    });
    const result = message ? await parseMail(message, hash) : [];
    cursor.needsBody.delete(id);
    cache?.set(hash, result);
    return result;
  }

  for (;;) {
    if (!cursor.page) {
      const pageToken = cursor.pageToken;
      if (cursor.pages.has(pageToken))
        throw new Error(
          "Gmail repeated a page. Search again to check the remaining emails.",
        );
      const list = await get<{
        messages?: { id: string }[];
        nextPageToken?: string;
      }>("", {
        q: query,
        maxResults: "200",
        fields: "messages(id),nextPageToken",
        ...(pageToken ? { pageToken } : {}),
      });
      if (!list) throw new Error("Gmail didn't return a search page.");
      cursor.pages.add(pageToken);
      const ids = new Set(list.messages?.map((m) => m.id));
      cursor.page = {
        ids: Array.from(ids).filter((id) => !cursor.completed.has(id)),
        next: list.nextPageToken ?? "",
      };
    }
    const page = cursor.page;
    const screen = page.ids.length + cursor.completed.size >= 50;
    while (page.ids.length) {
      signal.throwIfAborted();
      const ids = page.ids.slice(0, 3);
      const results = await Promise.allSettled(
        ids.map((id) => read(id, screen)),
      );
      const candidates: Booking[] = [];
      for (const [i, result] of results.entries()) {
        if (result.status === "rejected") continue;
        cursor.completed.add(ids[i]);
        for (const item of result.value ?? []) {
          // Refresh enriches a booking without changing its schedule. Explicit
          // updates belong to the user-approved import workflow.
          if (item.change && !options.saved) continue;
          if (
            item &&
            (!options.flightsOnly || item.kind === "Flight") &&
            (!options.staysOnly ||
              item.kind === "Hotel" ||
              item.kind === "Airbnb")
          )
            candidates.push(item);
        }
      }
      page.ids = page.ids.filter((id) => !cursor.completed.has(id));
      yield { candidates, checked: cursor.completed.size };
      const failure = results.find((x) => x.status === "rejected");
      if (failure) throw failure.reason;
    }
    if (!page.next) break;
    cursor.pageToken = page.next;
    cursor.page = undefined;
  }
}
