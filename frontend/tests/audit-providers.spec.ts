import { createHash } from "node:crypto";
import { test, expect, type Page } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import type { Organizer } from "../lib/types";
import {
  direct,
  platforms,
  rooms,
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
                ? "application/octet-stream"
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
  await expect(status).toContainText(
    new Set(inbox.keys()).size + " emails checked",
  );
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

function score(samples: Sample[], rows: Reservation[]) {
  return samples.map(({ provider, format, id, expected }) => {
    const row = rows.find((r) => r.source_hash === hash(id));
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

for (const [group, samples] of Object.entries({ direct, platforms, rooms })) {
  test(
    group + " | imported values survive the organizer round trip",
    async ({ page }, info) => {
      const { save } = await review(
        page,
        samples,
        group === "rooms" ? "stays" : "flights",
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
        if (group !== "rooms") expect(row.details?.segments).toHaveLength(1);
    },
  );
}
