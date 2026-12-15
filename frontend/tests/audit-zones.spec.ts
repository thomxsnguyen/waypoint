import { test, expect, type Page, type Locator } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Day, FlightSegment, Organizer } from "../lib/types";

import {
  airports,
  confirmation,
  japan,
  layovers,
  matrix,
  type Leg,
} from "./audit-zones-data";

type Reservation = Organizer["reservations"][number];

async function addBookings(page: Page, path: string, bookings: Reservation[]) {
  const organizer: Organizer = await read(page, path + "/organizer");
  const reply = await page.request.put(base + path + "/organizer", {
    headers,
    data: {
      ...organizer,
      reservations: [...organizer.reservations, ...bookings],
    },
  });
  expect(reply.status()).toBe(200);
  return ((await read(page, path + "/organizer")) as Organizer).reservations;
}

function flight(name: string, segments: FlightSegment[]): Reservation {
  return {
    kind: "Flight",
    name,
    date: segments[0].departure_date!,
    reference: "",
    details: { segments },
  };
}

async function openDay(page: Page, path: string, n: number) {
  const days: Day[] = await read(page, path + "/days");
  const loaded = page.waitForResponse(
    (r) => r.url() === base + path + "/organizer" && r.status() === 200,
  );
  await page.goto(path + "/itinerary?day=" + days[n - 1].id);
  await loaded;
  await expect(
    page.getByRole("heading", { name: new RegExp("^Day " + n + " —") }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Plan this day" }),
  ).toBeEnabled();
  return page
    .getByRole("region", { name: "Day reservations" })
    .getByRole("link");
}

test.describe("Date line and skipped calendar dates", () => {
  test.use({
    timezoneId: "Pacific/Honolulu",
    viewport: { width: 390, height: 844 },
  });
  test("a two-date jump shows the middle day in transit, never the layover", async ({
    page,
  }) => {
    const trip = await create(page, {
      ...tokyo,
      destination: "Singapore",
      start_date: "2028-02-28",
      end_date: "2028-03-04",
      timezone: "Asia/Singapore",
    });
    const path = "/trips/" + trip.id;
    await addBookings(page, path, [
      flight("Island connection", [
        {
          origin: "SFO",
          destination: "SIN",
          departure_date: "2028-02-28",
          departure_time: "22:40",
          arrival_date: "2028-03-01",
          arrival_time: "07:50",
        },
        {
          origin: "SIN",
          destination: "SGN",
          departure_date: "2028-03-04",
          departure_time: "08:30",
          arrival_date: "2028-03-04",
          arrival_time: "09:35",
        },
      ]),
    ]);
    await login(page, path);
    const links = await openDay(page, path, 1);
    await expect(links).toContainText(["Takeoff from SFO · 22:40"]);
    await expect(links.first()).toContainText("Island connection");
    const next = page.getByRole("button", { name: "Next day" });
    await next.click();
    await expect(
      page.getByRole("heading", { name: /Day 2 — Tuesday, February 29/ }),
    ).toBeVisible();
    await test.info().attach("flight-day", {
      body: await page
        .getByRole("region", { name: "Daily itinerary" })
        .screenshot(),
      contentType: "image/png",
    });
    await expect(links).toContainText(["In transit · SFO → SIN"], {
      timeout: 3000,
    });
    await expect(links).not.toContainText("All day");
    await next.click();
    await expect(links).toContainText(["Landing at SIN · 07:50"]);
    for (const d of [4, 5]) {
      await next.click();
      await expect(
        page.getByRole("heading", { name: new RegExp("^Day " + d + " —") }),
      ).toBeVisible();
      await expect(links).toHaveCount(0);
    }
    await next.click();
    await expect(links).toContainText([
      "Takeoff from SIN · 08:30",
      "Landing at SGN · 09:35",
    ]);
  });
});

// Scroll clear of the mobile navigation bar.
async function center(control: Locator) {
  await control.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
}

// Deterministic Google responses only. The browser runs the real extractor,
// selection, persistence, booking details page and day navigation.
async function flightSearch(page: Page, path: string, tickets: unknown[]) {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
    google.accounts={oauth2:{initTokenClient:opts=>({requestAccessToken(){opts.callback({access_token:'synthetic', expires_in:3600})}})}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: { messages: tickets.map((_, i) => ({ id: String(i) })) },
      });
    const html =
      '<script type="application/ld+json">' +
      JSON.stringify(tickets[+id]) +
      "</script>";
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [
            { name: "Subject", value: "Your flight itinerary" },
            { name: "From", value: "tickets@example.test" },
          ],
          mimeType: "text/html",
          body: { data: Buffer.from(html).toString("base64url") },
        },
      },
    });
  });
  await login(page, path);
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("flights");
  return card;
}

async function reviewFlights(
  page: Page,
  path: string,
  tickets: unknown[],
  expected: number,
) {
  const card = await flightSearch(page, path, tickets);
  await center(card.getByText("Connect Gmail"));
  await card.getByText("Connect Gmail").click({ timeout: 7000 });
  await expect(card.getByRole("status")).toContainText("Select the bookings");
  const check = card.getByRole("checkbox");
  await expect(check).toHaveCount(expected);
  for (let i = 0; i < expected; i++) {
    await center(check.nth(i));
    await check.nth(i).check({ timeout: 7000 });
  }
  return card;
}

async function saveFlights(page: Page, path: string, count: number) {
  const card = page.getByRole("region", { name: "Your bookings" });
  const submit = card.getByText("Import selected (" + count + ")");
  await center(submit);
  await submit.click({ timeout: 7000 });
  await expect(card).toContainText("Saved to your trip.");
  await page.reload();
  await expect(card.locator(".booking-row")).toHaveCount(count);
  return ((await read(page, path + "/organizer")) as Organizer).reservations;
}

// Independent of the parser and the app date formatter. The ISO offset
// disambiguates the repeated 01:30 on the US fall-back Sunday.
function localInstant(iso: string, zone: string, date?: string, time?: string) {
  const input = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(input);
  const fields = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  expect(date).toBe([fields.year, fields.month, fields.day].join("-"));
  expect(time).toBe(fields.hour + ":" + fields.minute);
  return Date.parse(date + "T" + time + iso.slice(-6));
}

async function verifyDetails(
  page: Page,
  path: string,
  booking: Reservation,
  expected: Leg[],
) {
  const segments = booking.details!.segments!;
  expect(segments).toHaveLength(expected.length);
  await page.goto(path + "/bookings/" + booking.id);
  const itinerary = page
    .getByRole("list", { name: "Flight itinerary" })
    .getByRole("listitem");
  await expect(itinerary).toHaveCount(expected.length);
  await expect(page.getByRole("article")).toContainText("Local airport times");
  await expect(page.getByRole("article")).toContainText(booking.reference);
  for (const [i, leg] of expected.entries()) {
    const actual = segments[i];
    expect(actual).toMatchObject({
      origin: leg.origin,
      destination: leg.destination,
      airline: leg.airline,
      flight_number: leg.number,
    });
    const start = localInstant(
      leg.start,
      airports[leg.origin],
      actual.departure_date,
      actual.departure_time,
    );
    const end = localInstant(
      leg.end,
      airports[leg.destination],
      actual.arrival_date,
      actual.arrival_time,
    );
    expect((end - start) / 60000, leg.number + " minutes").toBe(leg.minutes);
    await expect(itinerary.nth(i).locator("b")).toHaveText([
      leg.origin,
      leg.destination,
    ]);
    await expect(page.getByRole("article")).toContainText(leg.number);
    const times = itinerary.nth(i).locator("time");
    const stamps = await times.evaluateAll((items) =>
      items.map((item) => item.getAttribute("datetime")),
    );
    expect(stamps).toEqual([
      actual.departure_time,
      actual.departure_date,
      actual.arrival_time,
      actual.arrival_date,
    ]);
    const date = (day: string) =>
      new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    await expect(times).toHaveText([
      actual.departure_time!,
      date(actual.departure_date!),
      actual.arrival_time!,
      date(actual.arrival_date!),
    ]);
  }
}

for (const [i, timezoneId] of [
  "Asia/Kathmandu",
  "Pacific/Auckland",
  "America/New_York",
].entries()) {
  test.describe("Airport dates viewed in " + timezoneId, () => {
    test.use({
      timezoneId,
      viewport: { width: [360, 800, 1360][i], height: 900 },
    });
    const legs = matrix.slice(i * 3, i * 3 + 3);
    test(
      legs.map((l) => l.origin + "→" + l.destination).join(", ") +
        " survive import and reload",
      async ({ page }) => {
        expect(
          await page.evaluate(() =>
            new Date("2028-01-12T00:00Z").getTimezoneOffset(),
          ),
        ).toBe([-345, -780, 300][i]);
        const trip = await create(page, {
          ...tokyo,
          start_date: "2028-01-31",
          end_date: "2028-02-03",
        });
        const path = "/trips/" + trip.id;
        const card = await reviewFlights(
          page,
          path,
          legs.map((l, n) => confirmation([l], "TIME0" + n)),
          3,
        );
        for (const l of legs) await expect(card).toContainText(l.number);
        const rows = await saveFlights(page, path, 3);
        for (const [n, l] of legs.entries()) {
          const row = rows.find((b) => b.reference === "TIME0" + n)!;
          expect(row.date).toBe(l.start.slice(0, 10));
          await verifyDetails(page, path, row, [l]);
          await expect(page.getByRole("article")).toContainText(
            "Economy · Seat 24A",
          );
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(page.viewportSize()!.width);
        }
        if (i === 0) {
          // The second flight lands one local date before it takes off.
          const links = await openDay(page, path, 2);
          await expect(links).toHaveCount(2);
          await expect(links).toContainText([
            "Landing at HND · 16:30",
            "Landing at LAX · 17:00",
          ]);
          await page.getByRole("button", { name: "Next day" }).click();
          await expect(links).toHaveCount(1);
          await expect(links.first()).toContainText("Takeoff from HND · 00:15");
        }
      },
    );
  });
}

test.describe("Japan itinerary viewed from Europe", () => {
  test.use({
    timezoneId: "Europe/London",
    viewport: { width: 390, height: 844 },
  });
  test("scenario 2 pairs an overnight outbound with four nights, a rail transfer and a different return airport", async ({
    page,
    browser,
  }) => {
    const trip = await create(page, {
      ...tokyo,
      start_date: "2028-02-24",
      end_date: "2028-03-02",
    });
    const path = "/trips/" + trip.id;
    const original = confirmation(japan, "OPEN28");
    original.reservationFor[0].departureTime = "2028-02-23T10:00-08:00";
    original.reservationFor[0].arrivalTime = "2028-02-25T14:05+09:00";
    const card = await reviewFlights(page, path, [original], 1);
    await center(card.getByText("Edit details"));
    await card.getByText("Edit details").click();
    await card.getByText("Departure and arrival").click();
    const firstDate = card.getByLabel("Departure date").first();
    await expect(firstDate).toHaveValue("2028-02-23");
    await firstDate.fill("2028-02-24");
    await card.getByLabel("Arrival time").first().fill("14:15");
    expect((await read(page, path + "/organizer")).reservations).toEqual([]);
    const [saved] = await saveFlights(page, path, 1);
    expect(saved.date).toBe("2028-02-24");
    await verifyDetails(page, path, saved, japan);
    const refresh = page.getByRole("button", { name: "Refresh from Gmail" });
    await center(refresh);
    await refresh.click();
    await expect(
      page.getByText(/Booking refreshed|No additional details/),
    ).toBeVisible();
    const [retained] = (await read(page, path + "/organizer")).reservations;
    expect(retained.details.segments).toEqual(saved.details!.segments);
    const bookings = await addBookings(page, path, [
      {
        kind: "Hotel",
        name: "Tokyo hotel",
        date: "2028-02-25",
        reference: "TYO41",
        details: {
          arrival_time: "14:30",
          checkout: "2028-02-29",
          departure_time: "08:00",
        },
      },
      {
        kind: "Other",
        name: "Tokyo to Osaka train",
        date: "2028-02-29",
        reference: "TRAIN41",
        details: { arrival_time: "10:00", departure_time: "12:30" },
      },
      {
        kind: "Hotel",
        name: "Osaka hotel",
        date: "2028-02-29",
        reference: "OSA42",
        details: {
          arrival_time: "15:00",
          checkout: "2028-03-02",
          departure_time: "08:45",
        },
      },
    ]);
    for (const [name, nights] of [
      ["Tokyo hotel", "4 nights"],
      ["Osaka hotel", "2 nights"],
    ]) {
      const stay = bookings.find((b) => b.name === name)!;
      await page.goto(path + "/bookings/" + stay.id);
      await page.reload();
      const panel = page.getByRole("article");
      await expect(panel).toContainText(nights);
      await expect(panel.locator("time").first()).toHaveAttribute(
        "datetime",
        stay.date,
      );
      await expect(panel.locator("time").last()).toHaveAttribute(
        "datetime",
        stay.details!.checkout!,
      );
    }
    const links = await openDay(page, path, 1);
    const events = [
      ["Takeoff from LAX · 10:00"],
      ["Landing at NRT · 14:15", "Check-in · 14:30"],
      [],
      [],
      [],
      ["Check-out · 08:00", "Other · 10:00 – 12:30", "Check-in · 15:00"],
      [],
      [
        "Check-out · 08:45",
        "Takeoff from KIX · 16:40",
        "Landing at SFO · 09:30",
      ],
    ];
    for (const [i, expected] of events.entries()) {
      if (i) await page.getByRole("button", { name: "Next day" }).click();
      await expect(
        page.getByRole("heading", {
          name: new RegExp("^Day " + (i + 1) + " —"),
        }),
      ).toBeVisible();
      await expect(links).toHaveCount(expected.length);
      if (i === events.length - 1) {
        const group = page.getByRole("region", { name: "Day reservations" });
        await test.info().attach("return-day", {
          body: await group.screenshot(),
          contentType: "image/png",
        });
        await expect
          .soft(group)
          .toContainText("Japan Airlines · JL402", { timeout: 1500 });
        await expect
          .soft(group)
          .not.toContainText("United Airlines", { timeout: 1500 });
      }
      if (expected.length)
        await expect(links).toContainText(expected, { timeout: 2500 });
    }
    // Booking access is intentionally owner-only. Confirm day labels for a
    // second authenticated traveler without sharing private reservation data.
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Share trip" });
    await dialog.getByLabel("Invite as").selectOption("viewer");
    await dialog.getByRole("button", { name: "Create link" }).click();
    const invite = await dialog.getByLabel("Invitation link").inputValue();
    const context = await browser.newContext({
      baseURL: "http://localhost:3100",
      timezoneId: "Pacific/Honolulu",
      viewport: { width: 390, height: 844 },
    });
    try {
      await context.route("https://**", (r) => r.fulfill({ json: {} }));
      // The same owner can also view the identical booking in Honolulu.
      const owner = await context.newPage();
      await login(owner, path);
      await verifyDetails(owner, path, retained, japan);
      await owner.close();
      const guest = await context.newPage();
      await guest.goto(invite);
      await guest
        .getByRole("button", { name: "Sign in as traveler B" })
        .click();
      await guest.getByLabel("Your name").fill("Guest");
      await guest.getByRole("button", { name: "Join trip" }).click();
      await expect(
        guest.getByRole("heading", { name: "Day 1 — Thursday, February 24" }),
      ).toBeVisible();
      await guest.getByRole("button", { name: "Next day" }).click();
      await expect(
        guest.getByRole("heading", { name: "Day 2 — Friday, February 25" }),
      ).toBeVisible();
      await expect(
        guest.getByRole("region", { name: "Day reservations" }),
      ).toHaveCount(0);
      await expect(guest.getByText("Tokyo hotel")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test("three legs keep both layovers and refreshes never invent travel on free days", async ({
  page,
}) => {
  const trip = await create(page, {
    ...tokyo,
    destination: "Paris",
    timezone: "Europe/Paris",
    start_date: "2027-12-31",
    end_date: "2028-01-04",
  });
  const path = "/trips/" + trip.id;
  await reviewFlights(page, path, [confirmation(layovers, "VIA003")], 1);
  const [journey] = await saveFlights(page, path, 1);
  await verifyDetails(page, path, journey, layovers);
  await page.setViewportSize({ width: 375, height: 850 });
  const day = await openDay(page, path, 1);
  await expect(day).toHaveCount(3);
  await expect(day).toContainText([
    "Takeoff from LAX · 08:00",
    "Landing at JFK · 16:15",
    "Takeoff from JFK · 20:30",
  ]);
  await expect(day.last()).toContainText("British Airways · BA914");
  await page.getByRole("button", { name: "Next day" }).click();
  await page.reload();
  await expect(day).toHaveCount(1);
  await expect(day.first()).toContainText("Landing at LHR · 08:10");
  for (const date of ["January 2", "January 3"]) {
    await page.getByRole("button", { name: "Next day" }).click();
    await expect(
      page.getByRole("heading", { name: new RegExp(date) }),
    ).toBeVisible();
    await expect(day).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(day).toContainText([
    "Takeoff from LHR · 13:00",
    "Landing at CDG · 15:20",
  ]);
  await day.last().click();
  await expect(page).toHaveURL(path + "/bookings/" + journey.id);
});

test("codeshare import groups passenger tickets and keeps separate confirmations distinct", async ({
  page,
}) => {
  const trip = await create(page, {
    ...tokyo,
    start_date: "2028-01-31",
    end_date: "2028-02-02",
  });
  const path = "/trips/" + trip.id;
  function passenger(code: string, seat: string, ticket: string) {
    const item = confirmation([matrix[0]], code, seat);
    const marketed = item.reservationFor[0];
    return {
      ...item,
      underName: { name: seat === "11B" ? "Ari Miller" : "Casey Adams" },
      ticketNumber: ticket,
      priceCurrency: "USD",
      totalPrice: 999,
      reservationFor: {
        ...marketed,
        provider: { name: "Operating Test Airways" },
        departureGate: "T8",
        departureTerminal: "2",
        baggagePolicy: "BAGGAGE_VALUE",
      },
    };
  }
  await reviewFlights(
    page,
    path,
    [
      [
        passenger("ONE001", "11A", "TEST0001"),
        passenger("ONE001", "11B", "TEST0002"),
      ],
      passenger("TWO002", "12C", "TEST0003"),
      {
        ...confirmation([matrix[0]], "VOID03"),
        reservationStatus: "ReservationCancelled",
      },
    ],
    2,
  );
  const saved = await saveFlights(page, path, 2);
  expect(saved.map((r) => r.reference).sort()).toEqual(["ONE001", "TWO002"]);
  for (const row of saved) {
    await verifyDetails(page, path, row, [matrix[0]]);
    expect(row.details?.segments?.[0].passengers).toEqual(
      row.reference === "ONE001"
        ? ["Casey Adams", "Ari Miller"]
        : ["Casey Adams"],
    );
    expect(row.details?.total).toBe("USD 999");
    expect(JSON.stringify(row)).not.toMatch(/TEST000|BAGGAGE_VALUE/);
    await expect(page.getByRole("article")).toContainText(
      "United Airlines · UA911",
    );
  }
});

test("a route and confirmation without any dates or optional service details stays undated", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const minimal = {
    "@type": "FlightReservation",
    reservationNumber: "NOHOUR",
    reservationFor: {
      "@type": "Flight",
      departureAirport: { iataCode: "HND" },
      arrivalAirport: { iataCode: "LAX" },
    },
  };
  await reviewFlights(page, path, [minimal], 1);
  const [saved] = await saveFlights(page, path, 1);
  expect(saved.date).toBe("");
  expect(saved.details?.segments).toEqual([
    { origin: "HND", destination: "LAX" },
  ]);
  await page.goto(path + "/bookings/" + saved.id);
  await expect(page.getByRole("article")).toContainText("NOHOUR");
  await expect(page.getByRole("article").locator("time")).toHaveCount(0);
  await expect(await openDay(page, path, 1)).toHaveCount(0);
});

// This is a Gmail text search. There is no airport selector in manual
// reservations and the flight search has no autocomplete endpoint.
test("Gmail Flights accepts airport codes, cities and typos as literal searches", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const card = await flightSearch(page, path, []);
  const field = card.getByRole("searchbox", { name: "Search Gmail" });
  await expect(field).toHaveAttribute(
    "placeholder",
    "Airline, airport or booking code",
  );
  await expect(
    card.getByRole("button", { name: "Connect Gmail" }),
  ).toBeEnabled();
  const samples = [
    "LAX",
    "los angeles",
    "Los Angeles International Airport",
    "lax",
    "Tokyo",
    "HND",
    "NRT",
    "New York",
    "NYC",
    "San Fran",
    "Ho Chi Minh City",
    "SGN",
    "Los Angles Interntional",
    "LAXX",
    "0Z",
  ];
  for (const input of samples) {
    await field.fill(input);
    await field.press("ArrowDown");
    await expect(field).toHaveValue(input);
    expect(await field.getAttribute("list")).toBeNull();
    await expect(card.getByRole("listbox")).toHaveCount(0);
    const outbound = page.waitForRequest("https://gmail.googleapis.com/**");
    await field.press("Enter");
    const query = new URL((await outbound).url()).searchParams.get("q");
    expect(query).toContain(
      input
        .split(" ")
        .map((token) => '"' + token + '"')
        .join(" "),
    );
    await expect(card.getByRole("status")).toContainText(
      "No new travel bookings",
    );
    await expect(field).toBeEnabled();
    await field.clear();
    await expect(field).toHaveValue("");
  }
  expect((await read(page, path + "/organizer")).reservations).toHaveLength(0);
});
