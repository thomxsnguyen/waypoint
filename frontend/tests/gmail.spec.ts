import { test, expect } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import { confirmationName, tripPlaces } from "../lib/gmail";

test.beforeEach(async ({ page }) => {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
 window.google.accounts={oauth2:{initTokenClient: opts=>({requestAccessToken(){
 if(opts.scope!=="https://www.googleapis.com/auth/gmail.readonly") throw Error();
 opts.callback({access_token:'test-only',expires_in:3600});
 }})}};`,
    }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler B" }).click();
  await openTrip(
    page,
    {
      name: "Winter trip",
      destination: "Mammoth Lakes",
      start_date: "2027-01-05",
      end_date: "2027-01-11",
      timezone: "America/Los_Angeles",
    },
    "e2e-user-b",
  );
});

test("Gmail failures distinguish disabled API and missing consent without displaying raw errors", async ({
  page,
}) => {
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  for (const [reason, expected] of [
    ["SERVICE_DISABLED", "Enable the Gmail API"],
    ["ACCESS_TOKEN_SCOPE_INSUFFICIENT", "allow Waypoint to read email"],
  ]) {
    await page.route(
      "https://gmail.googleapis.com/**",
      (route) =>
        route.fulfill({
          status: 403,
          json: { error: { message: "private data", details: [{ reason }] } },
        }),
      { times: 1 },
    );
    await card.getByRole("button", { name: "Connect Gmail" }).click();
    await expect(card.getByRole("status")).toContainText(expected);
    await expect(card).not.toContainText("private data");
  }
});

test("only reviewed Gmail bookings persist and repeat imports skip saved messages", async ({
  page,
}) => {
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer test-only");
    const id = new URL(request.url()).pathname.split("/").pop();
    if (id === "messages") {
      const q = new URL(request.url()).searchParams.get("q")!;
      expect(q).toContain("flight");
      expect(q).toContain("from:airbnb.com");
      expect(q).toContain("} {subject:reservation");
      expect(q).not.toContain("Mammoth");
    }
    if (id === "ad" || id === "account")
      return route.fulfill({
        json: {
          id,
          snippet: "Mammoth Lakes Jan 5, 2027",
          payload: {
            headers: [
              {
                name: "Subject",
                value:
                  id === "ad"
                    ? "Hotel deals for your trip"
                    : "Verification code",
              },
            ],
          },
        },
      });
    const json =
      id === "messages"
        ? {
            messages: [
              { id: "a" },
              { id: "b" },
              { id: "c" },
              { id: "ad" },
              { id: "account" },
            ],
          }
        : {
            id,
            snippet:
              id === "c"
                ? "Paris, March 2, 2028"
                : "Jan 5, 2027 confirmation code: ABC123",
            payload: {
              headers: [
                {
                  name: "Subject",
                  value:
                    id === "a"
                      ? "Airbnb confirmed"
                      : id === "b"
                        ? "Flight confirmed"
                        : "Hotel in Paris confirmed",
                },
              ],
            },
          };
    await route.fulfill({ json });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  async function scan() {
    await card.getByText("Import from Gmail").click();
    await card.getByLabel("Booking search").selectOption("all");
    await card
      .getByRole("button", { name: /Connect Gmail|Search Gmail/ })
      .click();
    await expect(
      card.getByRole("checkbox", { name: "Flight confirmed" }),
    ).toBeVisible();
  }
  await scan();
  await expect(card.getByRole("checkbox")).toHaveCount(3);
  await expect(
    card.getByRole("checkbox", { name: /Hotel in Paris/ }),
  ).toBeVisible();
  await expect(card.getByText(/Mar 2, 2028/)).toBeVisible();
  await expect(card.locator('[data-booking-logo="Airbnb"] svg')).toBeVisible();
  await card.getByRole("checkbox", { name: "Airbnb confirmed" }).check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue(
    "2027-01-05",
  );
  await expect(card.getByLabel("Confirmation reference")).toHaveValue("ABC123");
  await card.getByLabel("Booking name").fill("Snow cabin");
  await card.getByText("Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await page.reload();
  await expect(card.getByText("Snow cabin")).toBeVisible();
  await expect(card.getByText("Flight confirmed")).toHaveCount(0);
  await scan();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
});

test("one search finds distinct bookings after 30 messages and an empty page", async ({
  page,
}) => {
  const pages: (string | null)[] = [];
  const fetched: string[] = [];
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      const token = url.searchParams.get("pageToken");
      pages.push(token);
      if (!token)
        return route.fulfill({
          json: {
            messages: Array.from({ length: 30 }, (_, i) => ({ id: String(i) })),
            nextPageToken: "older",
          },
        });
      if (token === "older")
        return route.fulfill({
          json: { messages: [], nextPageToken: "oldest" },
        });
      return route.fulfill({
        json: { messages: [{ id: "29" }, { id: "30" }] },
      });
    }
    fetched.push(id);
    const older = id === "30";
    return route.fulfill({
      json: {
        id,
        snippet: older
          ? "Confirmation code: COAST23. Mar 4, 2025"
          : "Confirmation code: FOREST7. Jan 5, 2027",
        payload: {
          headers: [
            { name: "From", value: "host@airbnb.com" },
            {
              name: "Subject",
              value: older
                ? "Your stay at Coast House"
                : "RE: Your stay at Pine Lodge",
            },
          ],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(
    card.getByRole("checkbox", { name: /Coast House/ }),
  ).toBeVisible();
  await expect(
    card.getByRole("checkbox", { name: /Pine Lodge/ }),
  ).toBeVisible();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(card.getByRole("status")).toContainText(
    "31 emails checked · 2 new bookings",
  );
  expect(pages).toEqual([null, "older", "oldest"]);
  expect(fetched.sort()).toEqual(
    Array.from({ length: 31 }, (_, i) => String(i)).sort(),
  );
});

test("stay search accepts missing dates, automatically pages older results and supports direct lookup", async ({
  page,
}) => {
  const queries: string[] = [];
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop();
    if (id === "messages") {
      const q = url.searchParams.get("q")!;
      queries.push(q);
      const older = url.searchParams.get("pageToken") === "older";
      return route.fulfill({
        json:
          older || q.includes('"CABIN234"')
            ? { messages: [{ id: "stay" }] }
            : { messages: [], nextPageToken: "older" },
      });
    }
    return route.fulfill({
      json: {
        id,
        snippet: "Welcome! Your instructions are inside.",
        payload: {
          headers: [
            { name: "Subject", value: "Your stay at Pine Lodge" },
            { name: "From", value: "host@airbnb.com" },
          ],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("stays");
  await card.getByText("Connect Gmail", { exact: true }).click();
  const stay = card.getByRole("checkbox", { name: "Your stay at Pine Lodge" });
  await expect(stay).toBeVisible();
  expect(queries).toHaveLength(2);
  expect(queries[1]).toEqual(queries[0]);
  expect(queries[0]).toContain("from:booking.com");
  expect(queries[0]).toContain("from:airbnb.com");
  expect(queries[0]).toContain("subject:stay");
  await card.getByLabel("Booking search").selectOption("all");
  await card.getByLabel("Search Gmail").fill("CABIN234");
  await card.getByText("Search Gmail").click();
  await stay.check();
  await card.getByText("Edit details").click();
  expect(queries[2]).toBe('"CABIN234"');
  await expect(card.getByRole("combobox", { name: "Type" })).toHaveValue(
    "Airbnb",
  );
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue("");
});

test("Stays recognizes specialist and rewards bookings without treating every portal email as lodging", async ({
  page,
}) => {
  const mail = [
    [
      "notify@updates.hipcamp.com",
      "Your reservation is confirmed",
      "Check-in: Jan 5, 2027. Check-out: Jan 7, 2027. Confirmation code: CAMP123",
    ],
    [
      "Chase Travel <confirmations@travel.chase.com>",
      "Your booking is confirmed",
      "Hotel reservation at Hilton. Check-in: Jan 8, 2027. Check-out: Jan 10, 2027. Booking reference: PORT456",
    ],
    [
      "tickets@booking.com",
      "Your flight is confirmed",
      "Flight 123. Check-in opens 24 hours before departure.",
    ],
    ["offers@hipcamp.com", "Special offers for your next stay", "Save 20%."],
    ["alerts@chase.com", "Payment confirmation", "Your payment was received."],
    ["notify@hipcamp.com.invalid", "Reservation confirmed", "See you soon."],
  ];
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: { messages: mail.map((_, i) => ({ id: String(i) })) },
      });
    const [sender, subject, body] = mail[Number(id)];
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [
            { name: "From", value: sender },
            { name: "Subject", value: subject },
          ],
          mimeType: "text/plain",
          body: { data: Buffer.from(body).toString("base64url") },
        },
      },
    });
  });

  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("stays");
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(card).toContainText("Hipcamp");
  await expect(card).toContainText("Chase Travel");
  for (const [, subject] of mail.slice(0, 2))
    await card.getByRole("checkbox", { name: subject }).check();
  await card.getByText("Import selected (2)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();

  const trip = page.url();
  const organizer = await page.request.get(
    "http://localhost:18080/api/v1" + new URL(trip).pathname + "/organizer",
    { headers: { Authorization: "Bearer e2e-user-b" } },
  );
  expect(organizer.ok()).toBeTruthy();
  const { data } = await organizer.json();
  expect(data.reservations).toHaveLength(2);
  for (const [provider, reference, date] of [
    ["Hipcamp", "CAMP123", "2027-01-05"],
    ["Chase Travel", "PORT456", "2027-01-08"],
  ]) {
    const booking = data.reservations.find(
      (r: { reference: string }) => r.reference === reference,
    );
    expect(booking).toMatchObject({ date, details: { provider } });
    await page.goto(`${trip}/bookings/${booking.id}`);
    await expect(page.getByRole("article")).toContainText(provider);
  }
});

test("a stay provider suggestion narrows Gmail search and keeps booking filters", async ({
  page,
}) => {
  const searches: string[] = [];
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    searches.push(url.searchParams.get("q")!);
    return route.fulfill({ json: { messages: [] } });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("stays");
  const search = card.getByLabel("Search Gmail");
  await search.fill("raku");
  await expect(
    card.locator('datalist option[value="Rakuten Travel"]'),
  ).toHaveCount(1);
  await search.fill("Rakuten Travel");
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(card.getByRole("status")).toContainText(
    "No new travel bookings",
  );
  expect(searches).toHaveLength(1);
  expect(searches[0]).toContain("from:travel.rakuten.com");
  expect(searches[0]).toContain('"Rakuten Travel"');
  expect(searches[0]).toContain("subject:confirmation");
  expect(searches[0]).toContain("-category:promotions");
  expect(searches[0]).not.toContain("from:airbnb.com");
});

test("travel keywords in marketing and unrelated messages do not qualify as bookings", async ({
  page,
}) => {
  const noise = [
    "Take a look at your latest report",
    "Top price drops in Tokyo, selected for you!",
    "We Did Our Big One With 40% Off",
    "40% Off Everything—Cross Off Your List",
    "Thank you for applying to Genius Sports",
    "Just 2 days to get more for less!",
    "Pizza + sides? Yes please!",
    "Earn 750 bonus points, but not for long",
    "New Perk: Give them their first turns",
    "Your Weekend Movie Guide",
    "Meet Cora",
    "Thanks for placing a mobile order!",
    "Confirm the accuracy of your 6 open account(s)",
    "Warped Tour Returns in 2027!",
    "Happening Right Now — Holiday in the Park",
    "See Slayyyter in San Diego!",
    "Enjoy Spectacular Winter Blooms",
    "Follow us in merry measure!",
    "Your score changed. Check in to see.",
    "Your car, delivered wherever you are",
    "Create happy memories with these special offers!",
    "The Morning: Annual review",
    "Two Days Only: $1 to Join",
    "Hotel in Paris",
    "Airbnb recommendations",
  ];
  const subjects = [
    ...noise,
    "Your hotel reservation is confirmed",
    "Boarding pass for flight 128",
  ];
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      expect(url.searchParams.get("q")).toContain("-category:promotions");
      return route.fulfill({
        json: { messages: subjects.map((_, i) => ({ id: String(i) })) },
      });
    }
    return route.fulfill({
      json: {
        id,
        snippet: "Tokyo hotel and flight tickets · Jan 5, 2027",
        payload: {
          headers: [{ name: "Subject", value: subjects[Number(id)] }],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByText("Connect Gmail", { exact: true }).click();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  for (const subject of subjects.slice(noise.length))
    await expect(card.getByText(subject)).toBeVisible();
});

test("group confirmations automatically, ignore review requests and skip saved references", async ({
  page,
}) => {
  const mail = [
    [
      "[Booking 1234567890] Final Reminder: Would you recommend Pine Lodge?",
      "Confirmation number: 1234567890",
    ],
    ["[Booking 1234567890] Reservation confirmed", "Your room is ready"],
    [
      "Your hotel booking is confirmed",
      "Confirmation number: 1234567890. Jan 5, 2027",
    ],
    [
      "Your hotel booking is confirmed",
      "Confirmation number: 5555567890. Jan 5, 2027",
    ],
  ];
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: url.searchParams.has("pageToken")
          ? { messages: [{ id: "2" }] }
          : {
              messages: [{ id: "0" }, { id: "1" }, { id: "3" }],
              nextPageToken: "older",
            },
      });
    const [subject, snippet] = mail[Number(id)];
    return route.fulfill({
      json: {
        id,
        snippet,
        payload: {
          headers: [
            { name: "Subject", value: subject },
            { name: "From", value: "host@booking.com" },
          ],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByText("Connect Gmail", { exact: true }).click();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(card.getByText(/would you recommend/i)).toHaveCount(0);
  await card.getByRole("checkbox", { name: /1234567890/ }).check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue(
    "2027-01-05",
  );
  await card.getByLabel("Booking name").fill("Pine Lodge");
  await card.getByText("Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await expect(card.getByText("Pine Lodge", { exact: true })).toBeVisible();
  await card.getByText("Import from Gmail").click();
  await expect(card.getByRole("checkbox")).toHaveCount(1);
  await expect(card.getByText(/1234567890/)).toHaveCount(0);
  await expect(card.getByRole("status")).toContainText("1 already saved");
});

test("six Airbnb replies with a yearless range form one booking across pages", async ({
  page,
}) => {
  const subject =
    "Reservation for The Juniper Two-Bedroom Suite (Unit 6), Nov 20–22";
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: url.searchParams.has("pageToken")
          ? { messages: [{ id: "forward" }, { id: "later" }] }
          : {
              messages: Array.from({ length: 6 }, (_, i) => ({
                id: String(i),
              })),
              nextPageToken: "older",
            },
      });
    const value =
      id === "later"
        ? subject.replace("20–22", "24–26")
        : id === "forward"
          ? "Fwd: RE: " + subject.replace("–", " - ")
          : "RE: " + subject;
    return route.fulfill({
      json: {
        id,
        snippet: "A message from your host",
        payload: {
          headers: [
            { name: "Subject", value },
            { name: "From", value: "host@airbnb.com" },
          ],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByText("Connect Gmail", { exact: true }).click();
  const choices = card.getByRole("checkbox");
  await expect(choices).toHaveCount(2);
  await expect(card.getByText(/24–26/)).toBeVisible();
  await card.getByRole("checkbox", { name: /20–22/ }).check();
  await expect(card.getByLabel("Booking name")).toBeHidden();
  await expect(card.getByText("Date needed")).toHaveCount(0);
  await card.getByText("Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await page.reload();
  await expect(card.getByText(subject, { exact: true })).toBeVisible();
  await card.getByRole("link", { name: /View details/ }).click();
  await expect(page.getByText("Nov 20", { exact: true })).toBeVisible();
  await expect(page.getByText("Nov 22", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Open Airbnb Trips/ }),
  ).toHaveAttribute("href", "https://www.airbnb.com/trips");
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    const html = `<p>Check-in: Nov 20, 2027 at 3:00 PM</p><p>Check-out: Nov 22, 2027 at 11:00 AM</p><p>2 guests</p><p>Total paid: $420.00</p><p>Confirmation code: HM777ABC</p><a href="https://airbnb.com.example.org/trips/bad">View trip</a><a href="https://www.airbnb.com/trips/v1/reservation-details/HM777ABC?tracking=123">View reservation</a>`;
    return route.fulfill({
      json:
        id === "messages"
          ? { messages: [{ id: "0" }] }
          : {
              id,
              payload: {
                headers: [
                  { name: "Subject", value: subject },
                  { name: "From", value: "host@airbnb.com" },
                ],
                mimeType: "text/html",
                body: { data: Buffer.from(html).toString("base64url") },
              },
            },
    });
  });
  await page.getByRole("button", { name: "Refresh from Gmail" }).click();
  await expect(page.getByText("HM777ABC")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/3:00 PM/)).toBeVisible();
  await expect(page.getByText(/11:00 AM/)).toBeVisible();
  await expect(page.getByText("2 nights")).toBeVisible();
  await expect(page.getByText("$420.00")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Open reservation/ }),
  ).toHaveAttribute(
    "href",
    "https://www.airbnb.com/trips/v1/reservation-details/HM777ABC",
  );
  await expect(card.getByText(/24–26/)).toHaveCount(0);
});

test("autofill uses the confirmation body over a reply's estimated year", async ({
  page,
}) => {
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: {
          messages: [{ id: "reply" }, { id: "confirmation" }, { id: "other" }],
        },
      });
    const subject =
      "Reservation for The Juniper Two-Bedroom Suite (Unit 6), Nov " +
      (id === "other" ? "24–26" : "20–22");
    const html =
      "<p>Booked Jan 3, 2026</p><table><tr><td>Check-in</td><td>Sat, Nov 20, 2027</td></tr></table><b>Confirmation code</b><span> HMX72P94 </span>";
    return route.fulfill({
      json: {
        id,
        internalDate: String(Date.UTC(2026, 9, 1)),
        snippet: "A message from your host",
        payload: {
          headers: [
            { name: "Subject", value: subject },
            { name: "From", value: "host@airbnb.com" },
          ],
          parts:
            id === "confirmation"
              ? [
                  {
                    mimeType: "multipart/alternative",
                    parts: [
                      {
                        mimeType: "text/html",
                        body: { data: Buffer.from(html).toString("base64url") },
                      },
                    ],
                  },
                ]
              : [],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByText("Connect Gmail", { exact: true }).click();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(card.getByText(/Nov 24, 2026 \(estimated year\)/)).toBeVisible();
  await card.getByRole("checkbox", { name: /20–22/ }).check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue(
    "2027-11-20",
  );
  await expect(card.getByLabel("Confirmation reference")).toHaveValue(
    "HMX72P94",
  );
  await card.getByText("Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await page.reload();
  await expect(card.getByText("Nov 20, 2027", { exact: true })).toBeVisible();
  await card.getByRole("link", { name: /View details/ }).click();
  await expect(page.getByRole("heading", { name: /Juniper/ })).toBeVisible();
  await expect(page.getByText("HMX72P94")).toBeVisible();
  await expect(page.getByText("Check-in date")).toBeVisible();
  await page.reload();
  await expect(page.getByText("HMX72P94")).toBeVisible();
  await page.getByRole("link", { name: /Your bookings/ }).click();
  await expect(card).toBeVisible();
});

test("a stay with both dates in the email body survives a generic subject", async ({
  page,
}) => {
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      expect(url.searchParams.get("q")).toContain('"check-out"');
      return route.fulfill({
        json: {
          messages: [{ id: "stay" }, { id: "offer" }, { id: "missing" }],
        },
      });
    }
    const subject =
      id === "offer" ? "Special offers for your stay" : "Welcome to Lake House";
    const text =
      id === "missing"
        ? "Check-in: May 2, 2025"
        : "Check-in: May 2, 2025 Check-out: May 4, 2025";
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [{ name: "Subject", value: subject }],
          mimeType: "text/plain",
          body: { data: Buffer.from(text).toString("base64url") },
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("stays");
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(card.getByRole("status")).toContainText(
    "3 emails checked · 1 new booking",
  );
  await expect(
    card.getByRole("checkbox", { name: /Welcome to Lake House/ }),
  ).toBeVisible();
  await expect(card.getByText(/May 2, 2025/)).toBeVisible();
});

for (const stopped of [true, false]) {
  test(`keeps earlier bookings when a later Gmail page ${stopped ? "is stopped" : "fails"}`, async ({
    page,
  }) => {
    let finish!: () => void;
    const blocked = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route("https://gmail.googleapis.com/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("pageToken")) {
        if (stopped) await blocked;
        return route.fulfill({ status: 429, json: {} });
      }
      return route.fulfill({
        json: url.pathname.endsWith("/messages")
          ? { messages: [{ id: "one" }], nextPageToken: "older" }
          : {
              id: "one",
              payload: {
                headers: [
                  { name: "Subject", value: "Hotel booking confirmed" },
                ],
              },
            },
      });
    });
    const card = page.getByRole("region", { name: "Your bookings" });
    await card.getByText("Import from Gmail").click();
    await card.getByRole("button", { name: "Connect Gmail" }).click();
    try {
      const match = card.getByRole("checkbox", {
        name: /Hotel booking confirmed/,
      });
      await expect(match).toBeVisible();
      if (stopped)
        await card.getByRole("button", { name: "Stop search" }).click();
      await expect(card.getByRole("status")).toContainText(
        stopped ? "Search stopped" : "Search incomplete",
      );
      await expect(card.getByRole("status")).toContainText("1 email checked");
      await match.check();
      await expect(
        card.getByRole("button", { name: "Import selected (1)" }),
      ).toBeEnabled();
    } finally {
      finish();
    }
  });
}

test("This trip searches destination text and nearby stays and keeps unrelated notices out", async ({
  page,
}) => {
  const searches: string[] = [];
  const mail = [
    [
      "Welcome to the Juniper Suite",
      "Check-in: Nov 20, 2026. Check-out: Nov 22, 2026. Property address: 123 Sample Road, June Lake, CA 93529",
    ],
    [
      "Your Online Activity Confirmation",
      "Security settings updated on your Mammoth Lakes account.",
    ],
    [
      "Travel Reservation Center Trip ID # 1030857317",
      "Hotel name: Mammoth Lakes Lodge. Check-in: Oct 16, 2026.",
    ],
    [
      "Order confirmation for your lift tickets",
      "Mammoth Mountain. Confirmation code: SKI777. Ticket holder: Test Guest",
    ],
    [
      "Mammoth Lakes hotel deals",
      "Book your stay. Check-in: May 1, 2027. Check-out: May 4, 2027.",
    ],
  ];
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      searches.push(url.searchParams.get("q")!);
      return route.fulfill({
        json: { messages: mail.map((_, i) => ({ id: String(i) })) },
      });
    }
    const [subject, body] = mail[Number(id)];
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [{ name: "Subject", value: subject }],
          mimeType: "text/plain",
          body: { data: Buffer.from(body).toString("base64url") },
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await expect(card.getByLabel("Booking search")).toHaveValue("trip");
  await expect(card).toContainText("June Lake");
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  await expect(card.getByRole("status")).toContainText(
    "5 emails checked · 3 new bookings",
  );
  expect(searches[0]).toContain('{"Mammoth Lakes" "Mammoth" "June Lake" "MMH"}');
  expect(searches[0]).not.toMatch(/after:|before:|subject:"Mammoth/);
  await expect(
    card.getByRole("checkbox", { name: /Juniper Suite/ }),
  ).toBeVisible();
  await expect(
    card.getByRole("checkbox", { name: /lift tickets/ }),
  ).toBeVisible();
  await expect(
    card.getByText(/Online Activity Confirmation|hotel deals/),
  ).toHaveCount(0);
  await card.getByRole("checkbox", { name: /Mammoth Lakes Lodge/ }).check();
  await card.getByText("Edit details").click();
  await expect(card.getByLabel("Confirmation reference")).toHaveValue(
    "1030857317",
  );
  await expect(card.getByLabel("Booking name")).toHaveValue(
    "Mammoth Lakes Lodge",
  );
  await card.getByLabel("Booking search").selectOption("all");
  await card.getByRole("button", { name: "Search Gmail" }).click();
  await expect.poll(() => searches.length).toBe(2);
  expect(searches[1]).not.toContain("Mammoth");
});

test("quote only place names, keep other trip stops, ignore duplicate cities", () => {
  expect(
    tripPlaces("Montréal, QC", [
      "Montréal",
      "Québec City",
      'Blue" OR in:trash',
    ]),
  ).toEqual(["Montréal", "Québec City", "Blue OR in trash"]);
});

test("booking names require a specific label and an unambiguous value", () => {
  expect(
    confirmationName(
      "Hotel",
      "Hotel name: Mammoth Lakes Lodge. Check-in: Oct 16, 2026.",
    ),
  ).toBe("Mammoth Lakes Lodge");
  expect(confirmationName("Hotel", "Hotel name\n\nHôtel du Lac")).toBe(
    "Hôtel du Lac",
  );
  expect(confirmationName("Activity", "Tour: Canyon walk")).toBe("Canyon walk");
  expect(confirmationName("Restaurant", "Restaurant: Salt & Sage")).toBe(
    "Salt & Sage",
  );
  expect(
    confirmationName("Hotel", "Property: A Hotel\nHotel: B Hotel"),
  ).toBeUndefined();
  expect(
    confirmationName("Hotel", "Guest name: Alex\nProperty address: 123 Road"),
  ).toBeUndefined();
});

test("refresh replaces an imported subject with the hotel name and keeps personal titles", async ({
  page,
}) => {
  const { createHash } = await import("node:crypto");
  const { base } = await import("./fixtures/traveler");
  const auth = { Authorization: "Bearer e2e-user-b" };
  const path = new URL(page.url()).pathname;
  const url = base + path + "/organizer";
  const get = async () =>
    (await (await page.request.get(url, { headers: auth })).json()).data;
  const subject = "Travel Reservation Center Trip ID # 12345678";
  const stay = {
    name: subject,
    reference: "12345678",
    date: "2026-10-16",
    kind: "Hotel",
    source_hash: createHash("sha256").update("mail1").digest("hex"),
  };
  const save = async (name: string) => {
    const response = await page.request.put(url, {
      headers: auth,
      data: { ...(await get()), reservations: [{ ...stay, name }] },
    });
    expect(response.ok()).toBeTruthy();
    const saved = await get();
    await page.goto(path + "/bookings/" + saved.reservations[0].id);
  };
  await page.route("https://gmail.googleapis.com/**", (route) =>
    route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith("/messages")
        ? { messages: [{ id: "mail1" }] }
        : {
            id: "mail1",
            payload: {
              headers: [{ name: "Subject", value: subject }],
              mimeType: "text/html",
              body: {
                data: Buffer.from(
                  "<table><tr><td>Hotel name</td><td>Mountain View Lodge</td></tr></table><p>Check-in: Oct 16, 2026.</p>",
                ).toString("base64url"),
              },
            },
          },
    }),
  );
  for (const name of [subject, "Our cabin"]) {
    await save(name);
    if (name === subject)
      await expect(page.getByRole("article").getByRole("heading")).toHaveText(
        "Travel Reservation Center",
      );
    await page.getByRole("button", { name: "Refresh from Gmail" }).click();
    const expected = name === subject ? "Mountain View Lodge" : name;
    if (name === subject)
      await expect(page.getByRole("heading", { name: expected })).toBeVisible();
    else
      await expect(
        page.getByText("No additional details found."),
      ).toBeVisible();
    await page.goto(path);
    const card = page.getByRole("region", { name: "Your bookings" });
    await expect(card).toContainText(expected);
    await expect(card).not.toContainText("12345678");
    expect((await get()).reservations[0].reference).toBe("12345678");
  }
});
