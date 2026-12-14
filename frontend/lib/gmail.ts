import { extractDetails, monthIndex } from "./booking-details";
import { providerQuery, staySender } from "./stay-providers";
import type { Organizer } from "./types";

export type Booking = Organizer["reservations"][number];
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

function mailText(part: MailPart | undefined, links: string[]): string {
  if (!part || part.filename) return "";
  if (part.parts)
    return part.parts.map((child) => mailText(child, links)).join(" ");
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
    for (const a of template.content.querySelectorAll("a[href]")) {
      if (!/cancel|review|change|modify|delete/i.test(a.textContent ?? ""))
        links.push(a.getAttribute("href") ?? "");
    }
    template.content
      .querySelectorAll("script,style,head")
      .forEach((node) => node.remove());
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

function arrivalDate(
  subject: string,
  snippet: string,
  body: string,
  received?: string,
) {
  const range = subject.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\s+(\d{1,2})\s*[-–—]\s*\d{1,2}\b/i,
  );
  const arrival = body.match(
    /\b(check[ -]?in|arrival|departure|departing|pick[ -]?up)(?: date)?\b[:\s,–-]*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?((?:[a-z]+\s+\d{1,2},?\s+\d{4})|\d{4}-\d{2}-\d{2})/i,
  );
  const labeled = findDate(arrival?.[2] ?? "");
  if (arrival && labeled)
    return { date: labeled, checkIn: /^(?:check|arrival)/i.test(arrival[1]) };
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
  if (/\b(tickets?|activity|tour|museum|excursion)\b/i.test(text))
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
  const product = site && otherTravel(body);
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

// Show only known reasons. Google error payloads can contain request details.
async function gmailError(response: Response, readingMessage: boolean) {
  const body = await response.json().catch(() => null);
  const reasons = [
    body?.error?.errors?.[0]?.reason,
    body?.error?.details?.[0]?.reason,
  ];
  const has = (...codes: string[]) =>
    codes.some((code) => reasons.includes(code));
  const status = response.status;
  const prefix = `Gmail ${readingMessage ? "message" : "search"} error (${status}). `;
  let hint = "Try again later.";
  if (has("SERVICE_DISABLED", "accessNotConfigured")) {
    hint =
      "Enable the Gmail API in the Google Cloud project that owns Waypoint’s OAuth client. Wait a few minutes, then try again.";
  } else if (status === 401) {
    hint = "Your session expired or is invalid. Connect Gmail again.";
  } else if (
    has("insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT")
  ) {
    hint =
      "Connect Gmail again and allow Waypoint to read email on the Google consent screen.";
  } else if (has("domainPolicy")) {
    hint =
      "Your Google Workspace administrator blocks Gmail access for this app.";
  } else if (
    status === 429 ||
    has(
      "userRateLimitExceeded",
      "rateLimitExceeded",
      "dailyLimitExceeded",
      "quotaExceeded",
      "RATE_LIMIT_EXCEEDED",
    )
  ) {
    hint = "Gmail’s request limit was reached. Wait before trying again.";
  } else if (status === 403) {
    hint =
      "Google denied access. Check that the Gmail API is enabled and read access was granted.";
  } else if (status === 400) {
    hint =
      "Google rejected the request. Check that this account has an active Gmail inbox.";
  }
  return new Error(prefix + hint);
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
  "subject:reservation",
  "subject:booking",
  '"check-out"',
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
const travel = [
  ...stays,
  "airbnb",
  "vrbo",
  "lodging",
  "resort",
  "flight",
  "airline",
  "airport",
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
  '"boarding pass"',
  '"your trip"',
  '"your stay"',
  '"e-ticket"',
  ...[
    "opentable.com",
    "resy.com",
    "getyourguide.com",
    "viator.com",
    "amtrak.com",
    "delta.com",
    "united.com",
    "aa.com",
    "southwest.com",
    "hertz.com",
    "enterprise.com",
  ].map((domain) => "from:" + domain),
];
const bookingSignals = [
  "reservation",
  "booking",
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

function bookingQuery(keyword: string, staysOnly: boolean) {
  // An explicit confirmation code can locate a generic receipt even if
  // Gmail categorized it as a promotion. Still validate the email locally.
  if (/^(?=.*\d)[a-z0-9-]{5,24}$/i.test(keyword)) return '"' + keyword + '"';
  const provider = providerQuery(keyword);
  const terms = staysOnly ? stays : travel;
  const words = keyword.match(/[\p{L}\p{N}-]+/gu) ?? [];
  const filters = [
    ...(provider
      ? [provider]
      : [
          ...words.map((word) => '"' + word + '"'),
          "{" + terms.join(" ") + "}",
        ]),
    "{" +
      bookingSignals.join(" ") +
      ' "confirmation code" "confirmation number" "booking reference" "booking ID" "reservation number" "record locator" "check-out"}',
    "-category:promotions -subject:canceled -subject:cancelled -subject:cancellation -subject:newsletter -subject:deals -subject:survey -subject:feedback",
  ];
  return filters.join(" ");
}

// Gmail can match travel words in footers. Require independent evidence
// from the subject, sender and booking fields before offering an import.
function bookingKind(
  subject: string,
  sender: string,
  text: string,
  body: string,
  evidence: { reference: string; datedStay: boolean },
  staysOnly: boolean,
) {
  const { reference, datedStay } = evidence;
  if (
    (!datedStay && /\b(order|payment) confirmation\b/i.test(subject)) ||
    /\b(cancelled|canceled|verification code|password reset)\b/i.test(text) ||
    /\b(cancellation|deals?|newsletter|sale|promo code|save up to|price (alerts?|drops?)|book now|special offers?|bonus points|password|sign.in|transfer confirmation|account confirmation|membership confirmation|subscription confirmation|appointment reminder|applying|score changed)\b|%\s*off/i.test(
      subject,
    )
  )
    return;
  // Post-trip feedback emails often repeat the original booking number.
  if (
    /\b(would you recommend|how was your|rate your|review your|leave a review|write a review|share your experience|feedback|survey|tell us about your|review reminder)\b/i.test(
      subject,
    )
  )
    return;
  const site = staySender(sender);
  const kind = classify(subject, text, body, sender, site, datedStay);
  const lodging = kind === "Airbnb" || kind === "Hotel";
  if (staysOnly && !lodging) return;
  const travelContext =
    kind !== "Other" ||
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
  if (a.source_hash && a.source_hash === b.source_hash) return true;
  if (a.kind !== b.kind) return false;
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
  if (left && right)
    return (
      left === right && !(differentProviders && dated && a.date !== b.date)
    );
  if (differentProviders) return false;
  const title = (v: string) =>
    v
      .normalize("NFKC")
      .trim()
      .replace(/^(?:(?:re|fw|fwd):\s*)+/i, "")
      .replace(/\s+/g, " ")
      .replace(/\s*[-–—−]\s*/g, "-")
      .toLowerCase();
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
    /\b(?:(?:confirmation|booking|reservation)\s*(?:code|number|reference|no\.?|ID)|record locator|PNR)[: #]+([a-z0-9-]{5,24})\b/i,
  );
  const numbered = text.match(
    /\b(?:confirmation|booking|reservation)\s*#\s*([a-z0-9-]{5,24})\b/i,
  );
  return bracket?.[1] ?? labeled?.[1] ?? numbered?.[1] ?? "";
}

async function parseBooking(
  msg: Message,
  staysOnly: boolean,
): Promise<Booking | undefined> {
  const header = (name: string) =>
    msg.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ??
    "";
  const name = header("subject").trim();
  const text = name + " " + (msg.snippet ?? "");
  if (!name) return;
  const links: string[] = [];
  const body = mailText(msg.payload, links).replace(/\s+/g, " ").trim();
  const reference = bookingReference(text) || bookingReference(body);
  const { date, inferred, checkIn } = arrivalDate(
    name,
    msg.snippet ?? "",
    body,
    msg.internalDate,
  );
  const out = body.match(
    /\bcheck[ -]?out(?: date)?\b[:\s,–-]*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?((?:[a-z]+\s+\d{1,2},?\s+\d{4})|\d{4}-\d{2}-\d{2})/i,
  );
  const checkout = findDate(out?.[1] ?? "");
  const datedStay = Boolean(checkIn && checkout > date);
  const match = bookingKind(
    name,
    header("from"),
    text,
    body,
    { reference, datedStay },
    staysOnly,
  );
  if (!match) return;
  const { kind, provider } = match;
  const stay = kind === "Airbnb" || kind === "Hotel";
  const details = extractDetails(body, links, stay);
  if (provider) details.provider = provider;
  if (stay && checkout > date) details.checkout = checkout;
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(msg.id),
  );
  const source_hash = Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  return {
    name:
      name.replace(/^(?:(?:re|fw|fwd):\s*)+/i, "").slice(0, 120) ||
      name.slice(0, 120),
    kind,
    date,
    inferred,
    reference,
    source_hash,
    details,
  };
}

export async function* discover(
  token: string,
  signal: AbortSignal,
  options: { keyword: string; staysOnly: boolean },
) {
  async function get<T>(
    suffix: string,
    params: Record<string, string>,
  ): Promise<T> {
    const response = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages" +
        suffix +
        "?" +
        new URLSearchParams(params),
      {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal,
      },
    );
    if (!response.ok) throw await gmailError(response, Boolean(suffix));
    return response.json();
  }
  const query = bookingQuery(options.keyword, options.staysOnly);
  const seen = new Set<string>();
  const pages = new Set<string>();
  let pageToken: string | undefined;
  let checked = 0;
  do {
    if (pageToken) {
      if (pages.has(pageToken))
        throw new Error(
          "Gmail repeated a page. Search again to check the remaining emails.",
        );
      pages.add(pageToken);
    }
    const list: { messages?: { id: string }[]; nextPageToken?: string } =
      await get("", {
        q: query,
        maxResults: "30",
        fields: "messages(id),nextPageToken",
        ...(pageToken ? { pageToken } : {}),
      });
    const ids = [];
    for (const { id } of list.messages ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    for (let i = 0; i < ids.length; i += 5) {
      const batch = await Promise.all(
        ids.slice(i, i + 5).map(async (id) => {
          const message = await get<Message>("/" + encodeURIComponent(id), {
            format: "full",
            fields: "id,internalDate,snippet,payload",
          });
          return parseBooking(message, options.staysOnly);
        }),
      );
      checked += batch.length;
      yield {
        candidates: batch.filter((booking) => booking !== undefined),
        checked,
      };
    }
    // Empty pages and pages of duplicate IDs can still have older matches.
    pageToken = list.nextPageToken;
  } while (pageToken);
}
