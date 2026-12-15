import { createHash } from "node:crypto";
import { test, expect, type Page } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import type { Organizer } from "../lib/types";
import {
  bundled,
  spanish,
  limits,
  direct,
  platforms,
  rooms,
  stress,
  rejected,
  type Message,
  type Sample,
} from "./audit-providers.fixtures";

type Reservation = Organizer["reservations"][number];

async function review(page: Page, messages: Message[], scope = "all") {
  const inbox = new Map(messages.map((m) => [m.id, m]));
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/organizer"))
      writes++;
  });
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
      google.accounts = {oauth2:{initTokenClient: opts=>({requestAccessToken(){
        opts.callback({access_token:"synthetic",expires_in:3600});
      }})}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: { messages: messages.map(({ id }) => ({ id })) },
      });
    const { sender, subject, body, filename, corrupt } = inbox.get(id)!;
    return route.fulfill({
      json: {
        id,
        internalDate: String(Date.UTC(2026, 11, 14)),
        payload: {
          headers: [
            { name: "Subject", value: subject },
            { name: "From", value: sender },
          ],
          parts: [
            {
              filename,
              mimeType: filename
                ? filename.endsWith(".pdf")
                  ? "application/pdf"
                  : filename.endsWith(".png")
                    ? "image/png"
                    : "application/zip"
                : body.startsWith("<")
                  ? "text/html"
                  : "text/plain",
              body: {
                data: corrupt ? "%%%" : Buffer.from(body).toString("base64url"),
              },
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
      name: "Fixture tour",
      destination: "San Diego",
      start_date: "2027-01-05",
      end_date: "2027-01-11",
      timezone: "America/Los_Angeles",
    },
    "e2e-user-b",
  );
  const organizer =
    "http://localhost:18080/api/v1" +
    new URL(page.url()).pathname +
    "/organizer";
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption(scope);
  await card.getByText("Connect Gmail").click();
  const status = card.getByRole("status");
  await expect(status).toContainText(
    /Select the bookings|No new travel bookings/,
  );
  await expect(status).toContainText(inbox.size + " emails checked");
  const boxes = card.getByRole("checkbox");
  await expect(card.locator("input:checked")).toHaveCount(0);
  expect(writes).toBe(0);
  async function save() {
    const count = await boxes.count();
    for (let i = 0; i < count; i++) await boxes.nth(i).check();
    expect(writes).toBe(0);
    if (count) {
      await card.getByText("Import selected (" + count + ")").click();
      await expect(status).toContainText("Saved to your trip.");
      expect(writes).toBe(1);
    }
    // Independently read the saved trip. The PUT payload alone does not prove persistence.
    const response = await page.request.get(organizer, {
      headers: { Authorization: "Bearer e2e-user-b" },
    });
    expect(response.status()).toBe(200);
    const result: Organizer = (await response.json()).data;
    expect(result.reservations).toHaveLength(count);
    return result.reservations;
  }
  return { card, boxes, save };
}

const hash = (id: string) => createHash("sha256").update(id).digest("hex");

function score(samples: Sample[], rows: Reservation[], matchReference = false) {
  return samples.map(({ provider, format, id, expected }) => {
    const source =
      id === bundled.id ? hash(hash(id) + "/" + expected.reference) : hash(id);
    const row = rows.find(
      (r) =>
        r.source_hash === source &&
        (!matchReference || r.reference === expected.reference),
    );
    const actual: Record<string, unknown> = {
      ...row,
      ...row?.details,
      ...row?.details?.segments?.[0],
      date: row?.date,
    };
    const fields = Object.entries(expected).map(([key, value]) => {
      const got = actual[key] ?? "";
      const result =
        got === value ? "correct" : got === "" ? "missing" : "incorrect";
      return {
        key,
        result,
        ...(result !== "correct" ? { expected: value, got } : {}),
      };
    });
    return { provider, format, fields };
  });
}

for (const [group, samples] of Object.entries({
  direct,
  platforms,
  rooms,
  stress,
})) {
  test(
    group + " | imported values survive the organizer round trip",
    async ({ page }, info) => {
      const { save } = await review(
        page,
        samples,
        group === "rooms" ? "stays" : group === "stress" ? "all" : "flights",
      );
      const rows = await save();
      const scores = score(samples, rows);
      await info.attach(group + ".json", {
        body: JSON.stringify(scores),
        contentType: "application/json",
      });
      const errors = scores.flatMap(({ provider, fields }) =>
        fields
          .filter((f) => f.result !== "correct")
          .map((f) => ({ provider, ...f })),
      );
      expect.soft(errors).toEqual([]);
      expect(rows).toHaveLength(samples.length);
      for (const row of rows)
        if (row.kind === "Flight")
          expect(row.details?.segments).toHaveLength(1);
    },
  );
}

test("attachments, unrelated mail, referral ads and cancellations never offer an import", async ({
  page,
}) => {
  const { card, boxes } = await review(page, rejected);
  await expect(card.getByRole("status")).toContainText(
    "No new travel bookings",
  );
  await expect(boxes).toHaveCount(0);
  await test.info().attach("canceled-stay-filter", {
    body: await card.screenshot(),
    contentType: "image/png",
  });
});

test("group confirmations by identity without merging distinct rooms, passengers or dates", async ({
  page,
}) => {
  const flight = direct[0],
    stay = rooms[0];
  const forwarded = {
    ...stay,
    id: "fw",
    sender: "guest@example.test",
    subject: "Fwd: " + stay.subject,
  };
  const pass = {
    ...flight,
    id: "pass",
    subject: "Your boarding pass",
    body: "AA301 DFW to MIA\nDeparture: Jan 6, 2027 9:05 AM",
  };
  const messages = [
    flight,
    stay,
    // Five repeated receipts, four distinct additional bookings
    flight,
    forwarded,
    { ...stay, id: "normalized", body: stay.body.replace("W20800", "w-20800") },
    pass,
    { ...flight, id: "agency", sender: "receipt@expedia.com" },
    { ...stay, id: "room2", body: stay.body.replace("W20800", "W20801") },
    {
      ...flight,
      id: "passenger2",
      body: flight.body.replace("K10423", "K10424").replace("12D", "12E"),
    },
    { ...pass, id: "later", body: pass.body.replace("Jan 6", "Jan 9") },
    {
      ...rooms[1],
      id: "another",
      body: rooms[1].body
        .replace("W20801", "W20800")
        .replace("2027-01-07", "2027-01-08"),
    },
  ];
  const { save, card } = await review(page, messages);
  const rows = await save();
  await test.info().attach("separate-stays", {
    body: await card.screenshot(),
    contentType: "image/png",
  });
  expect(rows.find((r) => r.kind === "Hotel")).toMatchObject({
    name: "Linden Motel",
    details: { provider: "Booking.com", checkout: "2027-01-09" },
  });
  const identities = rows
    .map((r) =>
      [r.kind, r.reference, r.date, r.details?.segments?.[0]?.seat ?? ""].join(
        "/",
      ),
    )
    .sort();
  expect(identities).toEqual(
    [
      "Flight/K10423/2027-01-06/12D",
      "Flight/K10424/2027-01-06/12E",
      "Flight//2027-01-09/",
      "Airbnb/W20800/2027-01-07/",
      "Airbnb/W20801/2027-01-07/",
      "Hotel/W20800/2027-01-08/",
    ].sort(),
  );
  await card.getByText("Import from Gmail").click();
  await expect(card.getByRole("status")).toContainText("6 already saved");
  await expect(card.getByRole("checkbox")).toHaveCount(0);
});

test("split forwarded confirmations by code without mixing passengers and parse a Spanish stay", async ({
  page,
}, info) => {
  const { save } = await review(page, [bundled, spanish]);
  const rows = await save();
  const scores = score(limits, rows, true);
  await info.attach("limits.json", {
    body: JSON.stringify(scores),
    contentType: "application/json",
  });
  expect(rows).toHaveLength(3);
  expect(new Set(rows.map((r) => r.source_hash)).size).toBe(3);
  expect(
    scores.flatMap((s) => s.fields.filter((f) => f.result !== "correct")),
  ).toEqual([]);
  for (const row of rows) {
    const expected = limits.find(
      (s) => s.expected.reference === row.reference,
    )?.expected;
    expect(expected).toBeDefined();
    expect(row.kind).toBe(expected!.kind);
    if (row.date) expect(row.date).toBe(expected!.date);
    for (const leg of row.details?.segments ?? []) {
      expect(leg.origin).toBe(expected!.origin);
      expect(leg.destination).toBe(expected!.destination);
      expect(leg.flight_number).toBe(expected!.flight_number);
    }
  }
});
