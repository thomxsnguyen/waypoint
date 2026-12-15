import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";
import { login, read } from "./fixtures/traveler";

const groupTrip = {
  name: "Vegas weekend for six",
  destination: "Las Vegas",
  start_date: "2027-03-12",
  end_date: "2027-03-15",
  timezone: "America/Los_Angeles",
  description: "Six friends sharing a suite, shows and hiking.",
};
const organizerApi = "**/api/v1/trips/*/organizer";
const reservations = (page: Page) =>
  page.getByRole("region", { name: "Reservations" }).getByRole("article");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function organizer(page: Page, trip = groupTrip) {
  await openTrip(page, trip);
  await page.getByRole("link", { name: "Organizer" }).click();
  await expect(button(page, "Add reservation")).toBeVisible();
}

async function draft(page: Page, kind: string, name: string, date: string) {
  await button(page, "Add reservation").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Type").selectOption(kind);
  await form.getByLabel("Reservation name").fill(name);
  await form.getByLabel("Date", { exact: true }).fill(date);
  return form;
}

async function saveDraft(page: Page) {
  await button(page, "Save reservation").click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

function gate() {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { waiting, release };
}

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("group C and fixed bookings D | six friends save confirmations in date order", async ({
  page,
}, info) => {
  await organizer(page);
  await expect(page.getByText("No reservations yet")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Switch trip" })).toHaveValue(
    new URL(page.url()).pathname.split("/")[2],
  );
  await mockMailbox(page, []);
  const current = page.url();
  await button(page, "Import from Gmail").click();
  await expect(button(page, "Connect Gmail")).toBeEnabled();
  await expect(page).toHaveURL(current);
  await button(page, "Close").click();
  await draft(page, "Other", "Skip this", "2027-03-12");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("No reservations yet")).toBeVisible();

  const saveMs: number[] = [];
  for (const [kind, name, date] of [
    ["Restaurant", "Dinner for six at 7 PM", "2027-03-14"],
    ["Hotel", "Shared suite for six", "2027-03-12"],
    ["Flight", "Return flight", "2027-03-15"],
    ["Activity", "Canyon tour 🎟️", "2027-03-13"],
    ["Car rental", "Minivan pickup", "2027-03-12"],
    ["Other", "Bus to downtown", "2027-03-14"],
  ]) {
    await draft(page, kind, name, date);
    const started = performance.now();
    await saveDraft(page);
    await expect(
      reservations(page).getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    saveMs.push(Math.round(performance.now() - started));
  }
  await info.attach("reservation-save", {
    contentType: "application/json",
    body: JSON.stringify({ saveMs }),
  });
  await page.reload();
  const rows = reservations(page);
  await expect(rows.getByRole("heading")).toHaveText([
    "Shared suite for six",
    "Minivan pickup",
    "Canyon tour 🎟️",
    "Dinner for six at 7 PM",
    "Bus to downtown",
    "Return flight",
  ]);
  await expect(rows).toContainText([
    "Hotel",
    "Car rental",
    "Activity",
    "Restaurant",
    "Other",
    "Flight",
  ]);
  await page.getByLabel("Switch trip").selectOption("all");
  await expect(page).toHaveURL(/\/trips$/);
});

test("budget C | cents, invalid entries, canceled edits, category totals and overage", async ({
  page,
}) => {
  await organizer(page);
  const panel = page.getByRole("region", { name: "Trip budget" });
  const budget = panel.getByLabel("Budget (USD)");
  for (const invalid of ["", "-1", "1.001", "1000000000"]) {
    await budget.fill(invalid);
    await button(page, "Set budget").click();
    await expect(budget).toBeFocused();
    expect(
      await budget.evaluate((input: HTMLInputElement) => input.validity.valid),
    ).toBe(false);
  }
  await budget.fill("600.30");
  await button(page, "Set budget").click();
  await expect(panel.getByRole("status")).toHaveText("Remaining $600.30");
  await button(page, "Edit budget").click();
  await budget.fill("1");
  await button(page, "Cancel").click();
  await expect(panel.getByRole("status")).toHaveText("Remaining $600.30");
  await button(page, "Add expense").click();
  const form = page.getByRole("dialog");
  await button(page, "Save expense").click();
  await expect(form.getByLabel("Expense", { exact: true })).toBeFocused();
  await form.getByLabel("Expense", { exact: true }).fill("Taxi");
  await button(page, "Save expense").click();
  await expect(form.getByLabel("Category")).toBeFocused();
  await form.getByLabel("Category").fill("Transit");
  for (const invalid of ["0", "-99.99", "0.001", "1000000000"]) {
    const amount = form.getByLabel("Amount (USD)");
    await amount.fill(invalid);
    await button(page, "Save expense").click();
    expect(
      await amount.evaluate((input: HTMLInputElement) => input.validity.valid),
    ).toBe(false);
  }
  await button(page, "Close dialog").click();
  await expect(panel.getByText("No expenses recorded yet.")).toBeVisible();
  for (const [name, category, amount] of [
    ["Suite for six", "Stay", "500"],
    ["Lunch", "Food", "60.10"],
    ["Late snack", "Food", "40.20"],
  ]) {
    await button(page, "Add expense").click();
    await form.getByLabel("Expense", { exact: true }).fill(name);
    await form.getByLabel("Category").fill(category);
    await form.getByLabel("Amount (USD)").fill(amount);
    await button(page, "Save expense").click();
    await expect(form).toBeHidden();
  }
  await page.reload();
  await expect(panel.getByRole("status")).toHaveText("Remaining $0.00");
  await panel.getByText("Spending by category").click();
  await expect(panel.getByText("$100.30")).toBeVisible();
  await button(page, "Edit budget").click();
  await budget.fill("600");
  await button(page, "Set budget").click();
  await expect(panel.getByRole("status")).toHaveText("Over budget by $0.30");
  const progress = panel.getByRole("progressbar", { name: "Budget spent" });
  await expect(progress).toHaveAttribute("value", "60000");
  await expect(progress).toHaveAttribute("max", "60000");
  await button(page, "Remove Late snack").click();
  await expect(panel.getByRole("status")).toHaveText("Remaining $39.90");
  await button(page, "Edit budget").click();
  await budget.fill("0");
  await button(page, "Set budget").click();
  await expect(progress).toBeHidden();
  await page.reload();
  await expect(panel.getByText("$560.10")).toBeVisible();
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  await expect(progress).toBeHidden();
});

test("concurrent edits | stale tab keeps draft and preserves first writer", async ({
  page,
  context,
}) => {
  await organizer(page);
  const second = await context.newPage();
  await login(second);
  await second.goto(page.url());
  const draft2 = await draft(second, "Activity", "Concert", "2027-03-13");
  await draft(page, "Restaurant", "Brunch", "2027-03-13");
  await saveDraft(page);
  await button(second, "Save reservation").click();
  await expect(draft2.getByRole("alert")).toContainText(
    "Another tab updated this organizer",
  );
  await expect(draft2.getByLabel("Reservation name")).toHaveValue("Concert");
  await expect(reservations(second)).toHaveText([/Brunch/]);
  await saveDraft(second);
  await page.reload();
  await expect(reservations(page)).toHaveText([/Brunch/, /Concert/]);
  await second.close();
});

test("recovery | delayed organizer, required fields, repeated save and retry", async ({
  page,
}) => {
  await organizer(page);
  const loading = gate();
  await page.route(organizerApi, async (route) => {
    await loading.waiting;
    await route.fulfill({
      status: 503,
      json: { error: { message: "Organizer temporarily unavailable." } },
    });
  });
  await page.reload();
  await expect(page.getByText("Loading organizer…")).toBeVisible();
  loading.release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Organizer temporarily unavailable.",
  );
  await page.unroute(organizerApi);
  await button(page, "Try again").click();
  const form = await draft(page, "Hotel", "", "");
  await button(page, "Save reservation").click();
  await expect(form.getByLabel("Reservation name")).toBeFocused();
  await form.getByLabel("Reservation name").fill("   ");
  await button(page, "Save reservation").click();
  await expect(form.getByLabel("Date", { exact: true })).toBeFocused();
  await form.getByLabel("Date", { exact: true }).fill("2027-03-12");
  await button(page, "Save reservation").click();
  await expect(form.getByRole("alert")).toContainText("Check the reservation");
  const name = "Hotel 山".repeat(40);
  await form.getByLabel("Reservation name").fill(name);
  await expect(form.getByLabel("Reservation name")).toHaveValue(
    name.slice(0, 200),
  );
  await form.getByLabel("Reservation name").fill("Canyon Lodge");
  const saving = gate();
  let attempts = 0;
  await page.route(organizerApi, async (route) => {
    if (route.request().method() === "PUT") {
      attempts++;
      await saving.waiting;
    }
    await route.continue();
  });
  await button(page, "Save reservation").dblclick();
  await expect(button(page, "Save reservation")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  saving.release();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(reservations(page)).toHaveText([/Canyon Lodge/]);
  expect(attempts).toBe(1);
});

test("international H | accept a Japanese booking label within the form limit", async ({
  page,
}) => {
  await organizer(page);
  const name = "東京駅発京都駅行き新幹線指定席".repeat(5);
  await draft(page, "Other", name, "2027-03-12");
  await saveDraft(page);
  await page.reload();
  await expect(reservations(page).getByRole("heading")).toHaveText(name);
});

test("international H | year-end stay, map, copy fallback, reload and stale links", async ({
  page,
}) => {
  await organizer(page, {
    name: "New year in Kyoto",
    destination: "Kyoto",
    start_date: "2027-12-31",
    end_date: "2028-01-03",
    timezone: "Asia/Tokyo",
    description: "Tokyo to Kyoto by train",
  });
  const address = "京都駅 北口 #2, Kyoto";
  const name = "Reservation for Maple House, Dec 31 – Jan 2";
  const form = await draft(page, "Airbnb", name, "2027-12-31");
  await form.getByLabel("Address").fill(address);
  await form.getByLabel("Confirmation reference").fill("JP-2030");
  await saveDraft(page);
  const row = reservations(page);
  await expect(row).toContainText("Dec 31, 2027");
  await expect(row).toContainText("Jan 2, 2028");
  await row.getByRole("link", { name: /View details/ }).click();
  await expect(page).toHaveURL(/\/bookings\/[^/]+$/);
  const detail = page.getByRole("article");
  await expect(detail.getByRole("heading")).toHaveText("Maple House");
  const link = page.url();
  const loading = gate();
  await page.route(organizerApi, async (route) => {
    await loading.waiting;
    await route.fulfill({
      status: 503,
      json: { error: { message: "Booking temporarily unavailable." } },
    });
  });
  await page.reload();
  await expect(page.getByText("Loading booking…")).toBeVisible();
  loading.release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Booking temporarily unavailable.",
  );
  await page.unroute(organizerApi);
  await button(page, "Try again").click();
  await expect(detail).toContainText("2 nights");
  await expect(detail.getByTitle("Trip time zone")).toContainText("Japan");
  await expect(
    detail.getByRole("link", { name: /Google Maps/ }),
  ).toHaveAttribute(
    "href",
    "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(address),
  );
  await expect(
    detail.getByRole("link", { name: "Open Airbnb Trips" }),
  ).toHaveAttribute("href", "https://www.airbnb.com/trips");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("Permission denied");
        },
      },
    });
  });
  await button(page, "Copy code").click();
  await expect(
    detail.getByText("Select the code to copy it manually."),
  ).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value;
        },
      },
    });
  });
  await button(page, "Copy code").click();
  await expect(detail.getByText("Copied", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.dataset.copied)).toBe(
    "JP-2030",
  );
  await page.getByRole("link", { name: "Your bookings" }).click();
  const card = page.getByRole("region", { name: "Your bookings" });
  await expect(card).toContainText(name);
  await card.getByRole("link", { name: /View details/ }).click();
  await page.getByRole("link", { name: "Manage reservations" }).click();
  await row.getByRole("button", { name: /Remove/ }).click();
  await page.getByRole("button", { name: "Remove booking", exact: true }).click();
  await expect(page.getByText("No reservations yet")).toBeVisible();
  await page.goto(link);
  await expect(
    page.getByText("This booking is no longer available."),
  ).toBeVisible();
});

test("ideas | mocked model unavailable, delayed, retried and disabled", async ({
  page,
}) => {
  const model = gate();
  let attempts = 0;
  let enabled = true;
  await page.route("**/api/v1/trips/*/suggestions", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { data: { enabled } } });
    attempts++;
    await model.waiting;
    if (attempts === 1)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Suggestions temporarily unavailable." } },
      });
    await route.fulfill({ json: { data: "Walk the Arts District." } });
  });
  await organizer(page);
  await button(page, "Suggest activities").click();
  await expect(button(page, "Generating…")).toBeDisabled();
  model.release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Suggestions temporarily unavailable.",
  );
  await button(page, "Suggest activities").click();
  await expect(page.getByText("Walk the Arts District.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  expect(attempts).toBe(2);
  enabled = false;
  const configured = page.waitForResponse("**/api/v1/trips/*/suggestions");
  await page.reload();
  await configured;
  await expect(page.getByText("No reservations yet")).toBeVisible();
  await expect(button(page, "Suggest activities")).toHaveCount(0);
});

type Confirmation = {
  subject: string;
  snippet?: string;
  sender?: string;
  body?: string;
};

async function mockMailbox(
  page: Page,
  messages: Confirmation[],
  denyFirst = false,
) {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};

      window.google.accounts = {oauth2: {initTokenClient: opts => ({
        requestAccessToken() {
          if (${denyFirst} && !sessionStorage.getItem("mock-denied")) {
            sessionStorage.setItem("mock-denied", "1");
            return opts.error_callback();
          }
          opts.callback({access_token:'synthetic',expires_in:3600});
        }
      })}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    if (id === "messages")
      return route.fulfill({
        json: { messages: messages.map((_, i) => ({ id: String(i) })) },
      });
    const message = messages[Number(id)];
    return route.fulfill({
      json: {
        id,
        snippet: message.snippet,
        payload: {
          headers: [
            { name: "Subject", value: message.subject },
            { name: "From", value: message.sender ?? "" },
          ],
          mimeType: "text/plain",
          body: { data: Buffer.from(message.body ?? "").toString("base64url") },
        },
      },
    });
  });
}

async function mailbox(
  page: Page,
  messages: Confirmation[],
  denyFirst = false,
) {
  await mockMailbox(page, messages, denyFirst);
  await openTrip(page, groupTrip);
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByRole("button", { name: "Import from Gmail" }).click();
  if (denyFirst) {
    await button(page, "Connect Gmail").click();
    await expect(card.getByRole("status")).toContainText(
      "Gmail wasn’t connected",
    );
  }
  const started = performance.now();
  await button(page, "Connect Gmail").click();
  await expect(card.getByRole("status")).toContainText("Select the bookings");
  await test.info().attach("synthetic-gmail-search", {
    contentType: "application/json",
    body: JSON.stringify({
      messages: messages.length,
      searchMs: Math.round(performance.now() - started),
    }),
  });
  return card;
}

test("Gmail D | mock consent, cancellation, correction, selected import and refresh", async ({
  page,
}, info) => {
  const messages = [
    {
      subject: "Flight confirmed",
      snippet: "Mar 12, 2027 Confirmation code: VEGAS12",
    },
    {
      subject: "Your hotel reservation",
      snippet: "Your stay was cancelled. Confirmation code: VOID123",
    },
    {
      subject: "Hotel confirmed",
      snippet: "Mar 13, 2027 Confirmation code: STAY134",
    },
  ];
  const card = await mailbox(page, messages, true);
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await expect(card).not.toContainText("Your hotel reservation");
  await expect(button(page, "Import selected (0)")).toBeDisabled();
  await card.getByRole("checkbox", { name: /Flight confirmed/ }).check();
  await card.getByText("Edit details").click();
  await card.getByLabel("Booking name").fill("Red-eye flight");
  await card.getByLabel("Type").selectOption("Other");
  await card.getByLabel("Date", { exact: true }).fill("2027-03-11");
  await card.getByLabel("Confirmation reference").fill("EYE-123");
  const started = performance.now();
  await button(page, "Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await info.attach("synthetic-gmail-import", {
    contentType: "application/json",
    body: JSON.stringify({ importMs: Math.round(performance.now() - started) }),
  });
  await page.reload();
  await expect(card).toContainText("Red-eye flight");
  await expect(card).toContainText("Mar 11, 2027");
  await expect(card).toContainText("Other");
  await expect(card).not.toContainText("Hotel confirmed");
  messages.length = 0;
  await card.getByRole("link", { name: /View details/ }).click();
  await expect(page.getByRole("article")).toContainText("EYE-123");
  await button(page, "Refresh from Gmail").click();
  await expect(page.getByText(/No matching confirmation found/)).toBeVisible();
  await expect(page.getByRole("article")).toContainText("EYE-123");
});

test("Gmail H | impossible dates stay pending and valid leap day survives", async ({
  page,
}) => {
  const card = await mailbox(page, [
    {
      subject: "Flight confirmed",
      snippet: "2027-02-30 Confirmation code: ERR0001",
    },
    {
      subject: "Hotel confirmed",
      snippet: "February 29, 2027 Confirmation code: ERR0002",
    },
    {
      subject: "Airbnb confirmed",
      snippet: "February 29, 2028 Confirmation code: VALID29",
    },
  ]);
  for (const [name, expected] of [
    ["Flight", ""],
    ["Hotel", ""],
    ["Airbnb", "2028-02-29"],
  ]) {
    const checkbox = card.getByRole("checkbox", { name: new RegExp(name) });
    await checkbox.check();
    await card.getByText("Edit details").click();
    await expect
      .soft(card.getByLabel("Date", { exact: true }))
      .toHaveValue(expected, { timeout: 1000 });
    await checkbox.uncheck();
  }
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card.getByRole("checkbox")).toHaveCount(0);
  await expect(card.getByRole("link", { name: /View details/ })).toHaveCount(0);
  await card.getByRole("button", { name: "Import from Gmail" }).click();
  await card.getByRole("checkbox", { name: /Flight/ }).check();
  await button(page, "Import selected (1)").click();
  await card.getByRole("link", { name: /View details/ }).click();
  await expect(page.getByRole("article")).toContainText("Date pending");
});

test("Gmail D | matching codes at different hotel providers stay separate", async ({
  page,
}) => {
  const card = await mailbox(page, [
    {
      subject: "Hotel confirmed in Kyoto",
      sender: "reservations@booking.com",
      snippet: "2027-01-20 Confirmation code: 555001",
    },
    {
      subject: "Hotel confirmed in Osaka",
      sender: "bookings@hotels.com",
      snippet: "2027-01-29 Confirmation code: 555001",
    },
    {
      subject: "RE: Hotel confirmed in Kyoto",
      sender: "reservations@booking.com",
      snippet: "2027-01-20 Confirmation code: 555001",
    },
  ]);
  await expect(card.getByRole("checkbox")).toHaveCount(2);
  await card.getByRole("checkbox", { name: /Kyoto/ }).check();
  await card.getByRole("checkbox", { name: /Osaka/ }).check();
  await button(page, "Import selected (2)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await page.reload();
  await expect(card.getByRole("link", { name: /View details/ })).toHaveCount(2);
});

test("Gmail H | year on a cross-month range belongs to the departure", async ({
  page,
}) => {
  const card = await mailbox(page, [
    {
      subject: "Reservation for Maple House, Dec 31 – Jan 2, 2028",
      sender: "host@airbnb.com",
    },
    {
      subject: "Reservation for Cedar House, Mar 30 – Apr 3, 2028",
      sender: "host@airbnb.com",
    },
  ]);
  for (const [name, date] of [
    ["Maple", "2027-12-31"],
    ["Cedar", "2028-03-30"],
  ]) {
    const checkbox = card.getByRole("checkbox", { name: new RegExp(name) });
    await checkbox.check();
    await card.getByText("Edit details").click();
    await expect
      .soft(card.getByLabel("Date", { exact: true }))
      .toHaveValue(date, { timeout: 1000 });
    await checkbox.uncheck();
  }
  await card.getByRole("checkbox", { name: /Maple/ }).check();
  await button(page, "Import selected (1)").click();
  await card.getByRole("link", { name: /View details/ }).click();
  const detail = page.getByRole("article");
  await expect(detail).toContainText("Dec 31, 2027");
  await expect(detail).toContainText("Jan 2, 2028");
  await expect(detail).toContainText("2 nights");
});

test("Gmail D | review survives another tab and ambiguous refresh keeps original", async ({
  page,
  context,
}) => {
  const notification = {
    subject: "Reservation for Desert House, Mar 13–15",
    sender: "host@airbnb.com",
  };
  const messages: Confirmation[] = [notification];
  const card = await mailbox(page, messages);
  await card.getByRole("checkbox").check();
  const second = await context.newPage();
  await login(second);
  await second.goto(page.url() + "/organizer");
  await draft(second, "Restaurant", "Cafe", "2027-03-13");
  await saveDraft(second);
  await second.close();
  const reloaded = page.waitForResponse(
    (r) =>
      r.url().endsWith("/organizer") &&
      r.request().method() === "GET" &&
      r.ok(),
  );
  await button(page, "Import selected (1)").click();
  await expect(card.getByRole("status")).toContainText(
    "Another tab updated this organizer",
  );
  await reloaded;
  await expect(card.getByRole("checkbox")).toBeChecked();
  await button(page, "Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await expect(card.getByText("Cafe")).toBeVisible();
  await card
    .getByRole("link", { name: /View details/ })
    .last()
    .click();
  await expect(
    page.getByRole("heading", { name: "Desert House" }),
  ).toBeVisible();
  await button(page, "Refresh from Gmail").click();
  await expect(page.getByText("No additional details found.")).toBeVisible();
  messages.push(
    { ...notification, snippet: "Confirmation code: AB12345" },
    { ...notification, snippet: "Confirmation code: XY12345" },
  );
  await button(page, "Refresh from Gmail").click();
  await expect(page.getByText(/Several reservations match/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("article")).toContainText("Desert House");
  await expect(button(page, "Copy code")).toHaveCount(0);
});

test("Gmail D | unavailable identity script offers recovery without saving", async ({
  page,
}) => {
  let attempts = 0;
  await page.route(
    /^https:\/\/accounts\.google\.com\/gsi\/client(?:\?retry=\d+)?$/,
    (route) =>
      ++attempts === 1
        ? route.abort()
        : route.fulfill({
            contentType: "application/javascript",
            body: "window.google=window.google||{};window.google.accounts={oauth2:{}};",
          }),
  );
  await openTrip(page, groupTrip);
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByRole("button", { name: "Import from Gmail" }).click();
  await expect(card.getByRole("status")).toContainText(
    "Google sign-in couldn’t load. Refresh to try again.",
  );
  await expect(button(page, "Connect Gmail")).toBeDisabled();
  await card.getByRole("button", { name: "Close" }).click();
  await card.getByRole("button", { name: "Import from Gmail" }).click();
  await expect(button(page, "Connect Gmail")).toBeEnabled();
  await expect(card.getByText(/Google sign-in couldn’t load/)).toHaveCount(0);
  expect(attempts).toBe(2);
  await card.getByRole("button", { name: "Close" }).click();
  await expect(card.getByRole("link", { name: /View details/ })).toHaveCount(0);
  await card.getByRole("link", { name: /Manage reservations/ }).click();
  await expect(page.getByText("No reservations yet")).toBeVisible();
});

test("direct Gmail import reviews only selected bookings on the current organizer", async ({
  page,
}) => {
  await mockMailbox(page, [
    {
      subject: "Hotel confirmed",
      snippet: "Mar 13, 2027 Confirmation code: STAY134",
      body: "Check-in: Mar 13, 2027 at 3:00 PM. Check-out: Mar 15, 2027 at 11:00 AM.",
    },
    {
      subject: "Flight confirmed",
      snippet: "Mar 12, 2027 Confirmation code: VEGAS12",
    },
  ]);
  await organizer(page);
  await draft(page, "Restaurant", "Dinner", "2027-03-12");
  await saveDraft(page);
  const url = page.url();
  const path = new URL(url).pathname;
  await page.setViewportSize({ width: 320, height: 720 });
  await button(page, "Import from Gmail").click();
  await button(page, "Connect Gmail").click();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(button(page, "Import selected (0)")).toBeDisabled();
  await expect(page).toHaveURL(url);
  await page.getByRole("checkbox", { name: /Hotel confirmed/ }).check();
  await page.getByText("Edit details").click();
  await expect(page.getByLabel("Booking name")).toHaveValue("Hotel confirmed");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  expect((await read(page, path)).reservations).toHaveLength(1);
  await button(page, "Import selected (1)").click();
  await expect(reservations(page)).toHaveText([/Dinner/, /Hotel confirmed/]);
  await expect(reservations(page).last()).toContainText("3:00 PM");
  await expect(reservations(page).last()).toContainText("11:00 AM");
  await expect(page).toHaveURL(url);
  await button(page, "Import from Gmail").click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect(
    page.getByRole("checkbox", { name: /Flight confirmed/ }),
  ).not.toBeChecked();
  await button(page, "Close").click();
  await page.reload();
  await expect(reservations(page)).toHaveText([/Dinner/, /Hotel confirmed/]);
  await page.getByLabel("Budget (USD)").fill("123");
  await button(page, "Set budget").click();
  await expect(page.getByText("$123.00", { exact: true })).toBeVisible();
  expect((await read(page, path)).reservations).toHaveLength(2);
});

test("optional booking times use the trip clock and reject an ambiguous overnight flight", async ({
  page,
}) => {
  await organizer(page);
  const path = new URL(page.url()).pathname;
  const form = await draft(page, "Flight", "Red-eye", "2027-03-12");
  await form.getByText("Departure and arrival").click();
  await expect(form).toContainText("Pacific Time");
  await form.getByLabel("Departure time").fill("22:30");
  await form.getByLabel("Arrival time").fill("08:15");
  await button(page, "Save reservation").click();
  await expect(form.getByRole("alert")).toContainText("overnight flight");
  await form.getByLabel("Arrival date").fill("2027-03-11");
  await button(page, "Save reservation").click();
  await expect(form.getByRole("alert")).toContainText("on or after departure");
  expect((await read(page, path)).reservations).toHaveLength(0);
  await form.getByLabel("Arrival date").fill("2027-03-13");
  await saveDraft(page);
  const stay = await draft(page, "Airbnb", "House", "2027-03-13");
  await stay.getByText("Check-in and check-out").click();
  await stay.getByLabel("Check-in time").fill("15:00");
  await stay.getByLabel("Check-out time").fill("11:00");
  await button(page, "Save reservation").click();
  await expect(stay.getByRole("alert")).toContainText(
    "check-out date after check-in",
  );
  await stay.getByLabel("Check-out date").fill("2027-03-15");
  await saveDraft(page);
  const dinner = await draft(page, "Restaurant", "Dinner", "2027-03-14");
  await dinner.getByText("Start and end times").click();
  await dinner.getByLabel("Start time").fill("19:00");
  await dinner.getByLabel("End time").fill("18:30");
  await button(page, "Save reservation").click();
  await expect(dinner.getByRole("alert")).toContainText("after the start");
  await dinner.getByLabel("End time").fill("20:30");
  await saveDraft(page);
  await page.reload();
  await expect(reservations(page)).toHaveText([
    /Departure.*22:30.*Arrival.*08:15/,
    /Check-in.*15:00.*Check-out.*11:00/,
    /Start.*19:00.*End.*20:30/,
  ]);
  expect((await read(page, path)).reservations).toMatchObject([
    {
      date: "2027-03-12",
      details: {
        departure_time: "22:30",
        arrival_time: "08:15",
        checkout: "2027-03-13",
      },
    },
    {
      date: "2027-03-13",
      details: {
        arrival_time: "15:00",
        departure_time: "11:00",
        checkout: "2027-03-15",
      },
    },
    {
      date: "2027-03-14",
      details: { arrival_time: "19:00", departure_time: "20:30" },
    },
  ]);
  await reservations(page)
    .first()
    .getByRole("link", { name: /View details/ })
    .click();
  await expect(page).toHaveURL(/\/bookings\/[^/]+$/);
  await expect(page.getByRole("article")).toContainText(
    /Departure date.*Mar 12, 2027.*22:30.*Arrival date.*Mar 13, 2027.*08:15/,
  );
});

test("Gmail flight times are optional, explicitly reviewed in the trip zone and validated before saving", async ({
  page,
}) => {
  const card = await mailbox(page, [
    {
      subject: "Flight confirmed",
      snippet: "Mar 12, 2027 Confirmation code: VEGAS12",
    },
  ]);
  await card.getByRole("checkbox").check();
  await card.getByText("Edit details").click();
  await card.getByText("Departure and arrival").click();
  await expect(card).toContainText("Pacific Time");
  await expect(card.getByLabel("Departure time")).toHaveValue("");
  await card.getByLabel("Departure time").fill("22:30");
  await card.getByLabel("Arrival time").fill("08:15");
  await button(page, "Import selected (1)").click();
  await expect(card.getByRole("status")).toContainText("overnight flight");
  await card.getByLabel("Arrival date").fill("2027-03-13");
  await button(page, "Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  const path = new URL(page.url()).pathname + "/organizer";
  expect((await read(page, path)).reservations).toMatchObject([
    {
      date: "2027-03-12",
      details: {
        departure_time: "22:30",
        arrival_time: "08:15",
        checkout: "2027-03-13",
      },
    },
  ]);
});
