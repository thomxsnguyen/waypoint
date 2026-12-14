import type { Organizer, Trip } from "./types";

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
  if (/hotel|check.in|your stay|lodging/i.test(text)) return "Hotel";
  if (/ticket|activity|tour\b/i.test(text)) return "Activity";
  return "Other";
}

function findDate(text: string, trip: Trip) {
  const matches =
    text.match(
      /\b(?:\d{4}-\d\d-\d\d|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?)\b/gi,
    ) ?? [];
  for (const match of matches) {
    const dates = /\d{4}/.test(match)
      ? [match]
      : [trip.start_date, trip.end_date].map(
          (d) => match + " " + d.slice(0, 4),
        );
    for (const d of dates) {
      const ms = Date.parse(d.includes("-") ? d : d + " 00:00 UTC");
      if (!Number.isFinite(ms)) continue;
      const iso = new Date(ms).toISOString().slice(0, 10);
      if (iso >= trip.start_date && iso <= trip.end_date) return iso;
    }
  }
  return "";
}

export async function discover(token: string, trip: Trip, signal: AbortSignal) {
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
    if (!response.ok)
      throw new Error("Couldn’t read Gmail. Reconnect and try again.");
    return response.json();
  }
  const list = await get<{ messages?: { id: string }[] }>("", {
    q: "{subject:reservation subject:booking subject:confirmed subject:confirmation subject:itinerary subject:tickets from:airbnb.com} -subject:canceled -subject:cancelled -subject:cancellation",
    maxResults: "30",
    fields: "messages(id)",
  });
  const candidates: Booking[] = [];
  const messages = list.messages ?? [];
  for (let i = 0; i < messages.length; i += 5) {
    const batch = await Promise.all(
      messages
        .slice(i, i + 5)
        .map(({ id }) =>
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
        /cancelled|canceled|verification code|password reset/i.test(
          text,
        )
      )
        continue;
      const date = findDate(text, trip);
      const city = trip.destination.split(",")[0].trim();
      if (!date && (!city || !text.toLowerCase().includes(city.toLowerCase())))
        continue;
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
  return candidates;
}
