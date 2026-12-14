import { test, expect, type Page } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import { sameBooking, type Booking } from "../lib/gmail";
import { dayReservations } from "../components/day-bookings";
import { manageFlight, mergeFlight } from "../lib/flight-bookings";
import { airportCodes } from "../lib/airport-search";

const outbound = {
  subject: "Your flight itinerary",
  body: `United Airlines
Confirmation code: K8LM9P
UA 123 • Los Angeles (LAX) to Tokyo (NRT)
Depart: Jan 5, 2027 10:30 AM
Arrive: Jan 6, 2027 3:45 PM
Cabin: Economy
Private passenger data here`,
};
const boarding = {
  subject: "Your boarding pass",
  body: "UA123 LAX → NRT. Departure Jan 5, 2027 10:30 AM. Seat: 24A",
};
const inbound = {
  subject: "Your return booking",
  body: `<script type="application/ld+json">${JSON.stringify({
    "@type": "FlightReservation",
    reservationStatus: "https://schema.org/ReservationConfirmed",
    reservationNumber: "K8LM9P",
    reservationFor: {
      "@type": "Flight",
      airline: { name: "United Airlines", iataCode: "UA" },
      flightNumber: "124",
      departureAirport: { iataCode: "NRT" },
      departureTime: "2027-01-11T17:20:00+09:00",
      arrivalAirport: { iataCode: "LAX" },
      arrivalTime: "2027-01-11T10:05:00-08:00",
    },
  })}</script><img src="https://tracking.invalid/pixel"><p>Receipt</p>`,
};

async function inbox(page: Page, messages: (typeof outbound)[]) {
  const queries: string[] = [];
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/organizer"))
      writes.push(request.postData()!);
    expect(request.url()).not.toContain("tracking.invalid");
  });
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
    google.accounts = {oauth2: {initTokenClient: opts => ({requestAccessToken(){
      opts.callback({access_token:"synthetic", expires_in:3600});
    }})}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      queries.push(url.searchParams.get("q")!);
      return route.fulfill({
        json: { messages: messages.map((_, i) => ({ id: String(i) })) },
      });
    }
    const { subject, body } = messages[+id];
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [
            { name: "Subject", value: subject },
            { name: "From", value: "ticketing@example.test" },
          ],
          parts: [
            {
              mimeType: body.startsWith("<") ? "text/html" : "text/plain",
              body: { data: Buffer.from(body).toString("base64url") },
            },
          ],
        },
      },
    });
  });
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler B" }).click();
  await openTrip(
    page,
    {
      name: "Tokyo break",
      destination: "Tokyo, Japan",
      start_date: "2027-01-06",
      end_date: "2027-01-11",
      timezone: "Asia/Tokyo",
    },
    "e2e-user-b",
  );
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  return { card, queries, writes };
}

test("a boarding pass, outbound receipt and JSON-LD return become one approved round trip", async ({
  page,
}) => {
  const { card, queries, writes } = await inbox(page, [
    boarding,
    inbound,
    outbound,
  ]);
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "3 emails checked · 1 new booking",
  );
  for (const name of ['"Tokyo"', '"HND"', '"NRT"'])
    expect(queries[0]).toContain(name);
  await expect(card.getByRole("checkbox")).not.toBeChecked();
  await expect(card).toContainText("Matches trip dates");
  await expect(card).toContainText("UA123");
  await expect(card).toContainText("UA124");
  await card.getByRole("checkbox").check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Confirmation reference")).toHaveValue("K8LM9P");
  await card.getByText("Departure and arrival").click();
  await expect(card.getByLabel("Departure time").first()).toHaveValue("10:30");
  await expect(card.getByLabel("Arrival date").first()).toHaveValue(
    "2027-01-06",
  );
  await card.getByLabel("Arrival time").first().fill("15:55");
  expect(writes).toHaveLength(0);
  await card.getByText("Import selected (1)").click();
  await expect(card).toContainText("Saved to your trip.");
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toMatch(
    /Private passenger|tracking.invalid|access_token|originalSubject/,
  );
  const saved = JSON.parse(writes[0]).reservations;
  expect(saved).toMatchObject([
    {
      kind: "Flight",
      date: "2027-01-05",
      reference: "K8LM9P",
      details: {
        segments: [
          {
            origin: "LAX",
            destination: "NRT",
            flight_number: "UA123",
            seat: "24A",
            cabin: "Economy",
            arrival_time: "15:55",
          },
          {
            origin: "NRT",
            destination: "LAX",
            flight_number: "UA124",
            departure_time: "17:20",
            arrival_time: "10:05",
          },
        ],
      },
    },
  ]);
  await page.reload();
  await expect(card).toContainText("15:55");
  await card.getByText("View details").click();
  const legs = page
    .getByRole("list", { name: "Flight itinerary" })
    .getByRole("listitem");
  await expect(
    page.getByRole("link", { name: "Manage flight" }),
  ).toHaveAttribute("href", "https://www.united.com/en/us/manageres/mytrips");
  await expect(legs).toHaveCount(2);
  await expect(legs.first()).toContainText("Seat 24A");
  await expect(legs.last()).toContainText("10:05");
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole("article")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Refresh from Gmail" }).click();
  await expect(
    page.getByText(/No additional details found|Booking refreshed/),
  ).toBeVisible();
  await expect(legs.first()).toContainText("15:55");
  await expect(legs).toHaveCount(2);
  await page.getByRole("link", { name: "Your bookings" }).click();
  await card.getByText("Import from Gmail").click();
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText("1 already saved");
  await expect(card.getByRole("checkbox")).toHaveCount(0);
});

test("Flights searches across destinations and rejects ads, cancellation and hotel matches", async ({
  page,
}) => {
  const { card, queries } = await inbox(page, [
    { ...outbound, body: outbound.body.replaceAll("2027", "2026") },
    {
      subject: "Your flight update",
      body:
        "Your flight has been cancelled. " +
        outbound.body.replace("K8LM9P", "VOID33"),
    },
    {
      subject: "Your hotel reservation",
      body: "Check-in: Jan 5, 2027. Check-out: Jan 9, 2027. Booking reference: HOTEL55",
    },
    {
      subject: "Fare alert for your flight",
      body: outbound.body.replace("K8LM9P", "ADS123"),
    },
    {
      ...inbound,
      body: inbound.body
        .replace("ReservationConfirmed", "ReservationCancelled")
        .replace("K8LM9P", "VOID12"),
    },
  ]);
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByLabel("Search Gmail").fill("United");
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "5 emails checked · 1 new booking",
  );
  expect(queries[0]).toContain('"United"');
  expect(queries[0]).toContain("from:united.com");
  expect(queries[0]).not.toMatch(/Tokyo|airbnb.com|NRT/);
  await expect(card).toContainText("Outside trip dates");
  await expect(card).toContainText("UA123");
  await card.getByRole("checkbox").check();
  await card.getByText("Edit details").click();
  await card.getByLabel("Type").selectOption("Other");
  await card.getByText("Import selected (1)").click();
  await expect(card).toContainText("Saved to your trip.");
});

test("airport lookup normalizes international cities and supports multi-city trips", async () => {
  expect(
    await airportCodes(["Montréal", "Los Angeles", "New York City", "Tokyo"]),
  ).toEqual(expect.arrayContaining(["YUL", "LAX", "JFK", "LGA", "NRT", "HND"]));
});

test("separate references or routes survive even when subject and date agree", () => {
  const segment = {
    origin: "LAX",
    destination: "NRT",
    departure_date: "2027-01-05",
    flight_number: "UA123",
  };
  const booking: Booking = {
    kind: "Flight",
    name: "Flight",
    date: "2027-01-05",
    reference: "X5ABCD",
    details: { segments: [segment] },
  };
  expect(sameBooking(booking, { ...booking, reference: "X6ABCD" })).toBe(false);
  expect(
    sameBooking(booking, {
      ...booking,
      reference: "",
      details: { segments: [{ ...segment, destination: "HND" }] },
    }),
  ).toBe(false);
  const merged = mergeFlight(booking, {
    ...booking,
    details: { segments: [{ ...segment, seat: "24A" }] },
  });
  expect(merged.details?.segments).toEqual([{ ...segment, seat: "24A" }]);
  expect(booking.details?.segments).toEqual([segment]);
  const corrected = { ...segment, departure_date: "2027-01-06" };
  const refreshed = mergeFlight(
    {
      ...booking,
      id: "saved",
      date: corrected.departure_date,
      details: { segments: [corrected] },
    },
    merged,
  );
  expect(refreshed.details?.segments).toEqual([{ ...corrected, seat: "24A" }]);
});

test("the day view shows each leg on its airport date, including connections", () => {
  const segments = [
    {
      origin: "LAX",
      destination: "NRT",
      flight_number: "UA123",
      departure_date: "2027-01-05",
      departure_time: "10:30",
      arrival_date: "2027-01-06",
      arrival_time: "15:45",
    },
    {
      origin: "NRT",
      destination: "KIX",
      flight_number: "NH800",
      departure_date: "2027-01-06",
      departure_time: "18:45",
    },
  ];
  const booking: Booking = {
    kind: "Flight",
    name: "Japan",
    date: "2027-01-05",
    reference: "",
    details: { segments },
  };
  expect(dayReservations("2027-01-06", [booking])).toMatchObject([
    { label: "Landing at NRT", time: "15:45" },
    { label: "Takeoff from NRT", time: "18:45" },
  ]);
  expect(dayReservations("2027-01-07", [booking])).toEqual([]);
  expect(manageFlight(segments)).toBeUndefined();
});
