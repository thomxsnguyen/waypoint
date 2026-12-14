import { expect, test, type Page } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";

const stay = {
  id: "stay",
  from: "reservations@example.test",
  subject: "Welcome to Lake House",
  body: "Check-in: Jan 5, 2027. Check-out: Jan 7, 2027. Confirmation code: STAY123",
};
const flight = {
  id: "flight",
  from: "tickets@example.test",
  subject: "Your flight is confirmed",
  body: "Departure: Jan 5, 2027. Record locator: FLY123",
};

async function mailbox(page: Page, messages: (typeof stay)[], failures = 0) {
  const reads = {
    lists: 0,
    metadata: [] as string[],
    full: [] as string[],
    failures,
  };
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
        window.google.accounts = {oauth2: {initTokenClient: opts => ({
          requestAccessToken() {
            sessionStorage.setItem("consents", String(Number(sessionStorage.getItem("consents")) + 1));
            opts.callback({access_token: "synthetic", expires_in: 3600});
          }
        })}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      reads.lists++;
      return route.fulfill({
        json: { messages: messages.map(({ id }) => ({ id })) },
      });
    }
    const message = messages.find((m) => m.id === id)!;
    const headers = [
      { name: "Subject", value: message.subject },
      { name: "From", value: message.from },
    ];
    if (url.searchParams.get("format") === "metadata") {
      reads.metadata.push(id);
      return route.fulfill({ json: { id, payload: { headers } } });
    }
    expect(url.searchParams.get("format")).toBe("full");
    reads.full.push(id);
    if (id === flight.id && reads.failures > 0) {
      reads.failures--;
      return route.fulfill({
        status: 403,
        json: { error: { errors: [{ reason: "userRateLimitExceeded" }] } },
      });
    }
    return route.fulfill({
      json: {
        id,
        snippet: "Thanks for booking with us.",
        payload: {
          headers,
          mimeType: "text/plain",
          body: { data: Buffer.from(message.body).toString("base64url") },
        },
      },
    });
  });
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
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByRole("button", { name: "Import from Gmail" }).click();
  await card.getByLabel("Booking search").selectOption("all");
  await card.getByRole("button", { name: "Connect Gmail" }).click();
  return { card, reads };
}

test("large Gmail searches screen noise and reuse results on a repeat search", async ({
  page,
}) => {
  const messages = [
    stay,
    ...Array.from({ length: 137 }, (_, i) => ({
      id: "promo-" + i,
      from: "offers@store.example.test",
      subject: "Hotel deals for your trip",
      body: "Save on your next purchase.",
    })),
    flight,
    {
      id: "dinner",
      from: "tables@example.test",
      subject: "Your restaurant reservation is confirmed",
      body: "Jan 6, 2027. Confirmation number: TABLE123",
    },
  ];
  const { card, reads } = await mailbox(page, messages);
  for (const pass of [1, 2]) {
    if (pass === 2) {
      await card.getByRole("button", { name: "Search Gmail" }).click();
      await expect.poll(() => reads.lists).toBe(2);
    }
    await expect(card.getByRole("status")).toContainText(
      "140 emails checked · 3 new bookings. Select the bookings",
      { timeout: 30000 },
    );
    await expect(card.getByRole("checkbox")).toHaveCount(3);
    await expect(
      card.getByRole("checkbox", { name: /Lake House/ }),
    ).toBeVisible();
    await expect(card.getByRole("checkbox", { name: /flight/ })).toBeVisible();
    await expect(
      card.getByRole("checkbox", { name: /restaurant/ }),
    ).toBeVisible();
    expect(reads.lists).toBe(pass);
    expect([...reads.metadata].sort()).toEqual(
      messages.map((m) => m.id).sort(),
    );
    expect([...reads.full].sort()).toEqual(["dinner", "flight", "stay"]);
  }
});

test("a temporary Gmail limit retries just the failed message without reconnecting", async ({
  page,
}) => {
  const { card, reads } = await mailbox(page, [stay, flight], 1);
  await expect(card.getByRole("status")).toContainText(
    "2 emails checked · 2 new bookings. Select the bookings",
  );
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  expect(reads.lists).toBe(1);
  expect([...reads.full].sort()).toEqual(["flight", "flight", "stay"]);
  expect(await page.evaluate(() => sessionStorage.getItem("consents"))).toBe(
    "1",
  );
});

test("resume after repeated Gmail limits preserves a selected and edited booking", async ({
  page,
}) => {
  const { card, reads } = await mailbox(page, [stay, flight], Infinity);
  const resume = card.getByRole("button", { name: "Resume search" });
  await expect(resume).toBeEnabled({ timeout: 15000 });
  await expect(card.getByRole("status")).toContainText(
    "Search incomplete. 1 email checked · 1 new booking",
  );
  expect([...reads.full].sort()).toEqual([
    "flight",
    "flight",
    "flight",
    "stay",
  ]);
  await card.getByRole("checkbox", { name: /Lake House/ }).check();
  await card.getByText("Edit details").click();
  await card.getByLabel("Booking name").fill("Cabin by the lake");
  reads.failures = 0;
  await resume.click();
  await expect(card.getByRole("status")).toContainText(
    "2 emails checked · 2 new bookings. Select the bookings",
    { timeout: 15000 },
  );
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(
    card.getByRole("checkbox", { name: /Cabin by the lake/ }),
  ).toBeChecked();
  await expect(
    card.getByRole("checkbox", { name: /flight/ }),
  ).not.toBeChecked();
  await expect(card.getByLabel("Booking name")).toHaveValue(
    "Cabin by the lake",
  );
  await expect(
    card.getByRole("button", { name: "Import selected (1)" }),
  ).toBeEnabled();
  expect(reads.lists).toBe(1);
  expect([...reads.full].sort()).toEqual([
    "flight",
    "flight",
    "flight",
    "flight",
    "stay",
  ]);
  expect(await page.evaluate(() => sessionStorage.getItem("consents"))).toBe(
    "1",
  );
});

test("a dense inbox pauses before the tab's quota budget and continues without another list", async ({
  page,
}) => {
  await page.clock.install();
  const messages = Array.from({ length: 90 }, (_, i) => ({
    ...stay,
    id: "dense-" + i,
  }));
  const { card, reads } = await mailbox(page, messages);
  const status = card.getByRole("status");
  await expect(status).toContainText("Pausing for Gmail", { timeout: 25000 });
  // One list (5), 15 metadata samples (300), and 84 full reads (5,040).
  // The next read would exceed the tab's 5,400-unit budget.
  expect(reads.metadata).toHaveLength(15);
  expect(reads.full).toHaveLength(84);
  await page.clock.fastForward(61000);
  await expect(status).toContainText(
    "90 emails checked · 1 new booking. Select the bookings",
  );
  expect(reads.lists).toBe(1);
  expect(new Set(reads.full).size).toBe(90);
});
