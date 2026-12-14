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

type Message = {
  id: string;
  snippet?: string;
  payload?: { headers?: { name: string; value: string }[] };
};
function classify(text: string) {
  if (/airbnb/i.test(text)) return "Airbnb";
  if (/flight|airlines|boarding pass/i.test(text)) return "Flight";
  if (/rental car|car rental|rent.a.car|hertz|avis\b/i.test(text))
    return "Car rental";
  if (/restaurant|opentable|resy\b|table for/i.test(text)) return "Restaurant";
  if (
    /hotel|check.in|your stay|lodging|vrbo|booking\.com|agoda|marriott|hilton|hyatt/i.test(
      text,
    )
  )
    return "Hotel";
  if (/ticket|activity|tour\b/i.test(text)) return "Activity";
  return "Other";
}

function findDate(text: string) {
  const matches =
    text.match(
      /\b(?:\d{4}-\d\d-\d\d|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi,
    ) ?? [];
  for (const match of matches) {
    // No trip year is implied when scanning the whole mailbox.
    const ms = Date.parse(match.includes("-") ? match : match + " 00:00 UTC");
    if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10);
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

const stayDomains = [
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
];
const stays = [
  ...stayDomains.map((domain) => "from:" + domain),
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
  "hotel",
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
  '"check-in"',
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
  "confirmation",
  "itinerary",
  "tickets",
  "ticket",
  '"boarding pass"',
  '"your stay"',
  '"your trip"',
  '"check-in"',
  '"arrival instructions"',
  '"table for"',
  '"pick-up details"',
];

function bookingQuery(keyword: string, staysOnly: boolean) {
  // Both groups must match in Gmail, including text beyond the snippet.
  const terms = staysOnly ? stays : travel;
  const search = keyword
    .trim()
    .replace(/["{}()]/g, " ")
    .trim();
  const prefix = search ? '"' + search + '" ' : "";
  return (
    prefix +
    "{" +
    terms.join(" ") +
    "} {" +
    bookingSignals.join(" ") +
    "} -in:sent -subject:canceled -subject:cancelled -subject:cancellation -subject:newsletter -subject:deals"
  );
}

export async function discover(
  token: string,
  signal: AbortSignal,
  options: { keyword: string; staysOnly: boolean; pageToken?: string },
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
  const { keyword, staysOnly, pageToken } = options;
  const list = await get<{
    messages?: { id: string }[];
    nextPageToken?: string;
  }>("", {
    q: bookingQuery(keyword, staysOnly),
    maxResults: "30",
    fields: "messages(id),nextPageToken",
    ...(pageToken ? { pageToken } : {}),
  });
  const candidates: Booking[] = [];
  const messages = list.messages ?? [];
  for (let i = 0; i < messages.length; i += 5) {
    const batch = await Promise.all(
      messages.slice(i, i + 5).map(({ id }) =>
        get<Message>("/" + encodeURIComponent(id), {
          format: "full",
          fields: "id,snippet,payload(headers)",
        }),
      ),
    );
    for (const msg of batch) {
      const header = (name: string) =>
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === name)
          ?.value ?? "";
      const name = header("subject").trim();
      const text = name + " " + (msg.snippet ?? "");
      if (
        !name ||
        /cancelled|canceled|verification code|password reset/i.test(text)
      )
        continue;
      if (
        /\b(deals?|newsletter|sale|promo code|save up to|price alert|book now|special offer|password|sign.in|order confirmation|appointment reminder)\b/i.test(
          name,
        )
      )
        continue;
      const date = findDate(text);
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(msg.id),
      );
      const source_hash = Array.from(new Uint8Array(hash), (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("");
      const reference =
        text.match(
          /(?:confirmation|booking|reservation)\s*(?:code|number|reference|#|ID)[: #]+([a-z0-9-]{5,20})\b/i,
        )?.[1] ?? "";
      candidates.push({
        name: name.slice(0, 120),
        kind: classify(header("from") + " " + text),
        date,
        reference,
        source_hash,
      });
    }
  }
  return { candidates, nextPageToken: list.nextPageToken };
}
