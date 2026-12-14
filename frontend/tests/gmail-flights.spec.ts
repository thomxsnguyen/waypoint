import { test, expect, type Page } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import { sameBooking, type Booking } from "../lib/gmail";
import { dayReservations } from "../components/day-bookings";
import { manageFlight, mergeFlight } from "../lib/flight-bookings";
import { airportCodes } from "../lib/airport-search";
import { airlineSender } from "../lib/flight-providers";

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

test("direct airline senders and agency receipts can describe the same round trip", () => {
  expect(airlineSender("Tickets <confirmation@notify.delta.com>")).toBe(
    "Delta Air Lines",
  );
  expect(
    airlineSender("delta.com <test@delta.com.example.org>"),
  ).toBeUndefined();
  const ticket: Booking = {
    kind: "Flight",
    name: "Outbound",
    reference: "ZX90Q1",
    date: "2027-01-05",
    details: {
      provider: "Trip.com",
      segments: [{ origin: "LAX", destination: "SEA" }],
    },
  };
  const back: Booking = {
    ...ticket,
    date: "2027-01-09",
    details: {
      provider: "Delta Air Lines",
      segments: [{ origin: "SEA", destination: "LAX" }],
    },
  };
  expect(sameBooking(ticket, back)).toBe(true);
  expect(
    sameBooking(ticket, {
      ...back,
      details: {
        ...back.details,
        segments: [{ origin: "DEN", destination: "PHX" }],
      },
    }),
  ).toBe(false);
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

test("airline and agency cards keep separate tickets, group itinerary copies and show local times", async ({
  page,
}) => {
  const premia = {
    subject: "Air Premia - Passenger Itinerary Email",
    body: `<p>Itinerary Booking No. Status XY93PQ Confirmed</p>
      <p>Itinerary 1 From To Aircraft · Flight</p>
      <p>SFO San Francisco Wed, 6 Jan 2027, 12:40 San Francisco International Airport · Terminal 1</p>
      <p>ICN Seoul Thu, 7 Jan 2027, 16:15 Incheon International Airport · Terminal 1</p>
      <p>B787-9 · YP900 Fare Class · Carry-on Check-in Counter Hours Duration Economy Standard(O)
      Wed, 6 Jan 2027, 08:15 ~ 09:30</p>
      <p>Itinerary 2 From To Aircraft · Flight</p>
      <p>ICN Seoul Mon, 11 Jan 2027, 16:00 Incheon International Airport · Terminal 1</p>
      <p>SFO San Francisco Mon, 11 Jan 2027, 10:00 San Francisco International Airport · Terminal 1</p>
      <p>B787-9 · YP901 Fare Class · Carry-on Check-in Counter Hours Duration Economy Standard(O)
      Mon, 11 Jan 2027, 12:30 ~ 13:30</p>`,
  };
  const summary = {
    subject: "Itinerary",
    body: `Trip.com Booking Details
      Korean Air · KE900（Economy） Departing：12:30, January 6, 2027, Los Angeles International Airport T1
      Arrival：14:20, January 7, 2027, Incheon International Airport T2
      Passenger Name Synthetic traveler 2000-01-01`,
  };
  const { card, writes } = await inbox(page, [
    premia,
    {
      subject: "Travel Reservation Center Trip ID # 555444",
      body: `Thank you for choosing Chase Travel. Airline confirmation: PB55MF
      Depart : Wed, Jan 06, 2027 (arrive Thu, Jan 07, 2027)
      12:40 pm SFO 04:15 pm ICN Next day arrival 10h 35m Air Premia YP 900 Fare: Economy Standard
      Return : Tue, Jan 12, 2027 04:00 pm ICN 10:00 am SFO Air Premia YP 901 Fare: Economy Standard`,
    },
    summary,
    {
      ...summary,
      body: summary.body
        .replace("12:30", "12:30 PM")
        .replace("14:20", "2:20 PM"),
    },
    {
      subject: "Flight Booking Confirmed",
      body: `Trip.com Airline Booking Reference (PNR): A98BCD
      Los Angeles to Seoul | January 6, 2027 * All times are local.
      12:30 LAX Los Angeles International Airport T1 Korean Air KE900 | Economy | Boeing 747 | Meal
      14:20 ICN Incheon International Airport T2 View policies`,
    },
    {
      ...premia,
      subject: "Air Premia - Your flight is approaching",
      body: premia.body.replace("XY93PQ", "NO1234"),
    },
    {
      subject: "Your hotel reservation",
      body: "Airport Hotel. Check-in: Jan 6, 2027. Check-out: Jan 8, 2027. Booking reference: HOTEL55",
    },
  ]);
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "7 emails checked · 3 new bookings",
  );
  const byProvider = (provider: string) =>
    card
      .locator("label.gmail-match")
      .filter({ has: page.locator(`[data-booking-logo="${provider}"]`) });
  const direct = byProvider("Air Premia");
  const agency = byProvider("Chase Travel");
  const tripCom = byProvider("Trip.com");
  for (const entry of [direct, agency, tripCom]) {
    await expect(entry).toHaveCount(1);
    await expect(entry.locator("img")).toBeVisible();
    await expect
      .poll(() =>
        entry
          .locator("img")
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  await expect(direct).toContainText("YP900");
  await expect(direct).toContainText("YP901");
  await expect(direct).not.toContainText("08:15");
  await expect(agency).toContainText("Booked through Chase Travel");
  await expect(agency).toContainText("Jan 12, 2027");
  await expect(tripCom).toContainText("KE900");
  await expect(tripCom).toContainText("Jan 7, 2027");
  await expect(card).not.toContainText("Synthetic traveler");
  await direct.getByRole("checkbox").check();
  await tripCom.getByRole("checkbox").check();
  await card.getByText("Import selected (2)").click();
  await expect(card).toContainText("Saved to your trip.");
  expect(writes).toHaveLength(1);
  const saved = JSON.parse(writes[0]).reservations;
  expect(saved).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        reference: "XY93PQ",
        details: expect.objectContaining({
          provider: "Air Premia",
          segments: [
            expect.objectContaining({
              flight_number: "YP900",
              departure_time: "12:40",
              arrival_time: "16:15",
              arrival_date: "2027-01-07",
            }),
            expect.objectContaining({
              flight_number: "YP901",
              departure_time: "16:00",
              arrival_time: "10:00",
              arrival_date: "2027-01-11",
            }),
          ],
        }),
      }),
      expect.objectContaining({
        reference: "A98BCD",
        details: expect.objectContaining({
          provider: "Trip.com",
          segments: [
            expect.objectContaining({
              origin: "LAX",
              destination: "ICN",
              departure_time: "12:30",
              arrival_time: "14:20",
              arrival_date: "2027-01-07",
            }),
          ],
        }),
      }),
    ]),
  );
  await page.reload();
  const logo = '[data-booking-logo="Trip.com"] img';
  await expect(card.locator(logo)).toBeVisible();
  await card
    .locator(".booking-row")
    .filter({ has: page.locator(logo) })
    .getByText("View details")
    .click();
  await expect(page.getByRole("article").locator(logo)).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Flight itinerary" }).getByRole("listitem"),
  ).toHaveCount(1);
});

test("Air Seoul search uses a phrase and groups passenger tickets without using purchase dates", async ({
  page,
}) => {
  const ticket = {
    subject: "전자항공권 여정안내서 (Sample Traveler)",
    body: "에어서울 항공편 예매가 완료되었습니다. 예매번호 AB12PQ [AB12PQ] 구매일자 2026.10.11",
  };
  const { card, queries, writes } = await inbox(page, [
    ticket,
    { ...ticket, subject: "Fwd: 전자항공권 여정안내서 (Other Traveler)" },
    { ...ticket, subject: "[AIR SEOUL] Flight Cancellation" },
  ]);
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByLabel("Search Gmail").fill("Air Seoul");
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "3 emails checked · 1 new booking",
  );
  expect(queries[0]).toContain('"Air Seoul"');
  expect(queries[0]).not.toContain('"Air" "Seoul"');
  expect(queries[0]).toContain("subject:전자항공권");
  await expect(
    card.locator('[data-booking-logo="Air Seoul"] img'),
  ).toBeVisible();
  await expect(card).toContainText("Schedule unavailable");
  await expect(card).not.toContainText("Traveler");
  await expect(
    card.getByRole("link", { name: /Find ticket in Gmail/ }),
  ).toHaveAttribute("href", "https://mail.google.com/mail/u/0/#search/AB12PQ");
  await card.getByRole("checkbox").check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Confirmation reference")).toHaveValue("AB12PQ");
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue("");
  expect(writes).toHaveLength(0);
});

test("Flights retries a blank search and a truncated message without dropping the booking", async ({
  page,
}) => {
  const { card, writes } = await inbox(page, [outbound]);
  let searches = 0,
    messages = 0;
  await page.route("https://gmail.googleapis.com/**", (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/messages")) {
      if (++searches === 1)
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: "",
        });
    } else if (++messages === 1) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"payload":',
      });
    }
    return route.fallback();
  });
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "1 email checked · 1 new booking",
  );
  expect({ searches, messages }).toEqual({ searches: 2, messages: 2 });
  await expect(card.getByRole("checkbox")).not.toBeChecked();
  await expect(card).toContainText("UA123");
  expect(writes).toHaveLength(0);
});

test("Flights can resume an incomplete Gmail message and keep the other ticket", async ({
  page,
}) => {
  const { card, writes } = await inbox(page, [
    outbound,
    {
      ...outbound,
      body: outbound.body
        .replace("K8LM9P", "SECOND")
        .replace("UA 123", "UA 456"),
    },
  ]);
  const reads: Record<string, number> = {};
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    reads[id] = (reads[id] ?? 0) + 1;
    if (id === "1") {
      if (reads[id] === 1) return route.fulfill({ status: 204 });
      if (reads[id] === 2)
        return route.fulfill({ body: "null", contentType: "application/json" });
      if (reads[id] === 3) return route.fulfill({ json: {} });
    }
    return route.fallback();
  });
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByText("Connect Gmail").click();
  const resume = card.getByRole("button", { name: "Resume search" });
  await expect(resume).toBeEnabled({ timeout: 15000 });
  await expect(card.getByRole("status")).toContainText(
    "Search incomplete. 1 email checked · 1 new booking",
  );
  await expect(card.getByRole("status")).toContainText(
    "Gmail returned an incomplete response.",
  );
  await expect(card).not.toContainText("JSON");
  await card.getByRole("checkbox").check();
  await resume.click();
  await expect(card.getByRole("status")).toContainText(
    "2 emails checked · 2 new bookings",
    { timeout: 15000 },
  );
  await expect(card.getByRole("checkbox", { name: /UA123/ })).toBeChecked();
  await expect(card.getByRole("checkbox", { name: /UA456/ })).not.toBeChecked();
  expect(reads).toEqual({ messages: 1, "0": 1, "1": 4 });
  expect(writes).toHaveLength(0);
});

test("Flights treats a valid empty Gmail result as a completed search", async ({
  page,
}) => {
  const { card } = await inbox(page, []);
  let calls = 0;
  await page.route("https://gmail.googleapis.com/**", (route) => {
    calls++;
    return route.fulfill({ json: {} });
  });
  await card.getByLabel("Booking search").selectOption("flights");
  await card.getByText("Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText(
    "No new travel bookings. 0 emails checked",
  );
  await expect(
    card.getByRole("button", { name: "Search Gmail" }),
  ).toBeEnabled();
  expect(calls).toBe(1);
});
