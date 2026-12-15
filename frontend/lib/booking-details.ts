import type { Organizer } from "./types";

type Booking = Organizer["reservations"][number];
type Details = NonNullable<Booking["details"]>;

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export function monthIndex(name: string) {
  const prefix = name.slice(0, 3).toLowerCase();
  return months.findIndex((m) => m.toLowerCase() === prefix);
}

const range =
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\s*[-–—]\s*(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(\d{1,2})\b/i;

export function stayDates(booking: Booking) {
  const match = booking.name.match(range);
  const start = booking.date;
  let end = booking.details?.checkout;
  let startLabel = "",
    endLabel = "";
  if (match) {
    const first = monthIndex(match[1]),
      last = monthIndex(match[3] || match[1]);
    const a = Number(match[2]),
      b = Number(match[4]);
    if (a > 0 && a <= 31 && b > 0 && b <= 31) {
      startLabel = months[first] + " " + a;
      endLabel = months[last] + " " + b;
      if (start && !end) {
        const [year, m, d] = start.split("-").map(Number);
        const out = new Date(Date.UTC(year + Number(last < first), last, b));
        if (
          m === first + 1 &&
          d === a &&
          out.getUTCDate() === b &&
          out.toISOString().slice(0, 10) > start
        )
          end = out.toISOString().slice(0, 10);
      }
    }
  }
  const nights =
    start && end ? (Date.parse(end) - Date.parse(start)) / 86400000 : undefined;
  // Keep the original email subject for matching and Gmail searches.
  const property =
    match && endLabel && booking.name.endsWith(match[0])
      ? booking.name.slice(0, match.index).replace(/,?\s*$/, "")
      : booking.name;
  // Hide redundant portal IDs in legacy imports without changing the stored subject.
  const tripID =
    booking.source_hash && property.match(/\s+trip id[: #]+([\w-]+)$/i);
  const display =
    tripID && tripID[1].toUpperCase() === booking.reference.toUpperCase()
      ? property.slice(0, tripID.index)
      : property;
  const title = display.replace(/^reservation for\s+/i, "") || booking.name;
  return { start, end, startLabel, endLabel, nights, title };
}

// Only allow provider-owned HTTPS reservation pages. Never copy tracking
// parameters, redirect targets or sign-in tokens from an email.
export function officialBooking(raw?: string) {
  if (!raw) return;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return;
    const domain = u.hostname.replace(/^www\./, "");
    if (!/^[a-zA-Z0-9_./-]+$/.test(u.pathname)) return;
    if (
      (domain === "airbnb.com" &&
        /^\/(?:trips|reservation|reservations)\/.+/.test(u.pathname)) ||
      (domain === "vrbo.com" && /^\/trips\/.+/.test(u.pathname)) ||
      (["hotels.com", "expedia.com"].includes(domain) &&
        /^\/trips?\/.+/i.test(u.pathname)) ||
      (domain === "booking.com" && /^\/myreservations\/.+/.test(u.pathname))
    ) {
      return u.origin + u.pathname;
    }
  } catch {
    return;
  }
}

export function extractDetails(
  body: string,
  links: string[],
  stay: boolean,
): Details {
  const details: Details = {};
  const url = links.map(officialBooking).find(Boolean);
  if (url) details.url = url;
  const total = body.match(
    /\b(?:total(?: paid| price| amount| cost)?|grand total|amount paid)\s*:?\s*((?:USD|EUR|GBP|CAD|AUD|JPY|[$€£¥])\s*\d(?:[\d,.]*\d)?(?:\s*(?:USD|EUR|GBP|CAD|AUD|JPY))?|\d(?:[\d,.]*\d)?\s*(?:USD|EUR|GBP|CAD|AUD|JPY|[$€£¥]))/i,
  )?.[1];
  if (total && total.length <= 80) details.total = total;
  if (!stay) return details;
  const time = (label: string) =>
    body.match(
      new RegExp(
        label +
          "(?:(?!check[ -]?(?:in|out)).){0,55}?\\b((?:1[0-2]|0?[1-9])(?::[0-5]\\d)?\\s*[ap]\\.?m\\.?|(?:[01]?\\d|2[0-3]):[0-5]\\d)\\b",
        "i",
      ),
    )?.[1];
  const checkin = time("check[ -]?in"),
    checkout = time("check[ -]?out");
  if (checkin) details.arrival_time = checkin;
  if (checkout) details.departure_time = checkout;
  // After HTML is flattened, the end of a date can precede "Guests:".
  const guests =
    body.match(/\bguests?\s*:\s*(\d{1,2})\b/i)?.[1] ??
    body.match(/(?<![-./])\b(\d{1,2})\s+guests?\b(?!\s*:)/i)?.[1];
  if (guests) details.guests = guests;
  const address = body.match(
    /\b(?:property |hotel |listing )?address:\s*(.{5,180}?)(?=\s+(?:get directions|check[ -]?(?:in|out)|view map|guests?|confirmation|directions|host|total|https?:)|$)/i,
  )?.[1];
  if (
    address &&
    /\d/.test(address) &&
    !/@|password|access code|PIN\b/i.test(address)
  )
    details.address = address;
  return details;
}
