import { expect, test, type Page, fetchForPage } from "./fixtures/test";
import { base, create, login, read, tokyo } from "./fixtures/traveler";
import type { Day, Organizer } from "../lib/types";

const tripPath = (id: string) => "/trips/" + id;
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const form = (page: Page) => page.getByRole("dialog");
const org = (page: Page, path: string): Promise<Organizer> =>
  read(page, path + "/organizer");
const events = (page: Page) =>
  page.getByRole("region", { name: "Day reservations" });
const rows = (page: Page) =>
  page.getByRole("region", { name: "Reservations" }).getByRole("article");
const dinner = {
  subject: "Your restaurant reservation is confirmed",
  body: "Restaurant: Garden Table\nReservation date: April 12, 2030\nReservation time: 10:00 AM\nConfirmation code: MEAL55",
};
const house = {
  subject: "Your Airbnb booking is confirmed",
  body: "Property: Pine House\nCheck-in: April 10, 2030 at 3:00 PM\nCheck-out: April 14, 2030 at 11:00 AM\nProperty address: 20 Example Street, Tokyo\nGuests: 6\nTotal paid: USD 540.00\nConfirmation code: ROOM71",
};
const flight = (
  num: string,
  date: string,
  origin: string,
  destination: string,
  time: string,
  arrival: string,
) => ({
  subject: "Your flight itinerary",
  body: `United Airlines
Confirmation code: TRIP777
UA ${num} • ${origin} to ${destination}
Depart: ${date} ${time}
Arrive: ${arrival}
Cabin: Economy
Seat: 12A`,
});
const outbound = flight(
  "781",
  "Apr 9, 2030",
  "LAX",
  "HND",
  "10:30 AM",
  "Apr 10, 2030 3:00 PM",
);
const inbound = flight(
  "782",
  "Apr 14, 2030",
  "HND",
  "LAX",
  "6:00 PM",
  "Apr 14, 2030 12:00 PM",
);

async function mailbox(page: Page, letters: (typeof house)[]) {
  const state = { lists: 0, reads: 0, consents: 0, expired: false };
  await page.exposeFunction("recordConsent", () => {
    state.consents++;
  });
  await page.route("https://accounts.google.com/gsi/client", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `window.google=window.google||{};google.accounts={oauth2:{initTokenClient:o=>({requestAccessToken(){window.recordConsent();o.callback({access_token:"fixture",expires_in:3600});}})}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (state.expired) {
      state.expired = false;
      return route.fulfill({
        status: 401,
        json: { error: { message: "Do not echo credentials" } },
      });
    }
    if (id === "messages") {
      state.lists++;
      return route.fulfill({
        json: { messages: letters.map((_, i) => ({ id: "qa" + i })) },
      });
    }
    state.reads++;
    const item = letters[Number(id.slice(2))];
    return route.fulfill({
      json: {
        id,
        payload: {
          headers: [
            { name: "From", value: "bookings@example.test" },
            { name: "Subject", value: item.subject },
          ],
          mimeType: "text/plain",
          body: { data: Buffer.from(item.body).toString("base64url") },
        },
      },
    });
  });
  return state;
}
async function review(page: Page, scope = "all") {
  await button(page, "Import from Gmail").click();
  await page.getByLabel("Booking search").selectOption(scope);
  await button(page, "Connect Gmail").click();
}
async function choose(page: Page, n: number) {
  const choices = page.getByRole("checkbox");
  await expect(choices).toHaveCount(n);
  for (const option of await choices.all()) {
    await expect(option).not.toBeChecked();
    await option.check();
  }
  await button(page, "Import selected (" + n + ")").click();
  await expect(page.getByText("Saved to your trip.")).toBeVisible();
}
async function add(
  page: Page,
  kind: string,
  title: string,
  date: string,
  reference: string,
  time?: string,
) {
  await button(page, "Add reservation").click();
  const modal = form(page);
  await modal.getByLabel("Type").selectOption(kind);
  await modal.getByLabel("Reservation name").fill(title);
  await modal.getByLabel("Date", { exact: true }).fill(date);
  await modal.getByLabel("Confirmation reference").fill(reference);
  if (time) {
    await modal.getByText("Departure and arrival").click();
    await modal.getByLabel("Arrival time").fill(time);
  }
  await button(page, "Save reservation").click();
  await expect(modal).toBeHidden();
}

test.use({ trace: "on", video: "on" });

test.describe("A | scenario 1", () => {
  test.use({
    viewport: { width: 820, height: 1100 },
    hasTouch: true,
  });
  test("from a round trip, home and table to a planned five-day trip", async ({
    page,
  }, info) => {
    const path = tripPath((await create(page)).id);
    const mail = await mailbox(page, [inbound, outbound, house, dinner]);
    await login(page, path + "/organizer?planning=1");
    await expect(button(page, "Import from Gmail")).toBeVisible();
    const started = performance.now();
    await review(page, "trip");
    await expect(
      page.getByText(/4 emails checked · 3 new bookings/),
    ).toBeVisible();
    await info.attach("tablet-review", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await choose(page, 3);
    const imported = performance.now();
    const before = await org(page, path);
    expect(before.reservations).toHaveLength(3);
    expect(
      before.reservations
        .find((b) => b.kind === "Flight")
        ?.details?.segments?.map((l) => l.flight_number),
    ).toEqual(["UA781", "UA782"]);
    expect(before.reservations.find((b) => b.kind === "Airbnb")).toMatchObject({
      date: "2030-04-10",
      details: {
        address: "20 Example Street, Tokyo",
        guests: "6",
        checkout: "2030-04-14",
        total: "USD 540.00",
      },
    });
    expect(
      before.reservations.find((b) => b.kind === "Restaurant"),
    ).toMatchObject({ date: "2030-04-12", details: { arrival_time: "10:00" } });
    expect(mail).toMatchObject({ consents: 1, lists: 1, reads: 4 });
    await expect(page.getByText(/Check imported flights/)).toBeVisible();
    await page.getByRole("button", { name: "Plan open days" }).click();
    await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
    await expect(events(page)).toContainText("Landing at HND");
    await expect(events(page)).toContainText("Check-in");
    const days: Day[] = await read(page, path + "/days");
    expect(days).toHaveLength(5);
    expect(days.every((d) => d.activities.length > 0)).toBe(true);
    const early = days[0].activities.filter(
      (a) => a.start_time && a.start_time < "15:00",
    );
    expect(early).toEqual([]);
    expect(days[0].activities.map((a) => a.start_time)).toEqual(["16:00"]);
    await expect(events(page)).toContainText("00:00–16:00");
    await expect(events(page)).toContainText(
      "Confirm a later arrival with the property.",
    );
    await info.attach("arrival-review", {
      body: await events(page).screenshot(),
      contentType: "image/png",
    });
    expect(
      days[2].activities.every(
        (a) => a.start_time! >= "10:15" || a.start_time! < "10:00",
      ),
    ).toBe(true);
    for (const a of days[2].activities) {
      const [h, m] = a.start_time!.split(":").map(Number);
      const t = h * 60 + m;
      expect(t + a.duration_minutes <= 585 || t >= 615).toBe(true);
    }
    expect(await org(page, path)).toEqual(before);
    await info.attach("journey", {
      contentType: "application/json",
      body: JSON.stringify({
        importMs: Math.round(imported - started),
        throughPlanMs: Math.round(performance.now() - started),
        manualFields: 0,
        approvals: 3,
        earlyVisits: early.map((a) => a.start_time),
        activityCounts: days.map((day) => day.activities.length),
      }),
    });
  });
});

test("C | scenarios 3 and 8. Correct a six-hour delay, replace a cancelled flight and replan with changed lodging", async ({
  page,
}) => {
  const path = tripPath((await create(page)).id);
  await mailbox(page, [outbound, house]);
  await login(page, path + "/organizer?planning=1");
  await review(page);
  await choose(page, 2);
  const first = await org(page, path);
  const plane = first.reservations.find((r) => r.kind === "Flight")!;
  const home = first.reservations.find((r) => r.kind === "Airbnb")!;
  await page.getByRole("button", { name: "Plan open days" }).click();
  await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
  const plan = await read(page, path + "/days");
  await page.goto(path + "/organizer");
  await button(page, "Edit " + plane.name).click();
  await form(page).getByText("Departure and arrival").click();
  await form(page).getByLabel("Arrival time").fill("21:00");
  await button(page, "Save changes").click();
  await expect(form(page)).toBeHidden();
  await page.reload();
  await expect(rows(page).filter({ hasText: "UA781" })).toContainText("21:00");
  const edited = await org(page, path);
  const updated = edited.reservations.find((r) => r.id === plane.id)!;
  expect(updated).toEqual({
    ...plane,
    details: {
      ...plane.details,
      segments: [{ ...plane.details!.segments![0], arrival_time: "21:00" }],
    },
  });
  expect(edited.reservations).toContainEqual(home);
  await page.goto(path + "/itinerary");
  await expect(events(page)).toContainText("21:00");
  await expect(events(page)).not.toContainText("15:00");
  await expect(events(page)).toContainText("Flight conflict");
  await expect(events(page)).toContainText(
    "16:00 overlaps travel. Try another day.",
  );
  expect(await read(page, path + "/days")).toEqual(plan);
  await page.goto(path + "/organizer?planning=1");
  await button(page, "Remove " + plane.name).click();
  await button(page, "Remove booking").click();
  await expect(rows(page)).toHaveCount(1);
  await add(
    page,
    "Flight",
    "Japan Airlines replacement",
    tokyo.start_date,
    "REPLACE",
    "16:30",
  );
  await button(page, "Edit " + home.name).click();
  await form(page).getByText("Check-in and check-out").click();
  await expect(form(page).getByLabel("Check-in time")).toHaveValue("15:00");
  await form(page).getByLabel("Check-out date").fill("2030-04-13");
  await form(page).getByLabel("Address").fill("22 Example Street, Tokyo");
  await button(page, "Save changes").click();
  await expect(
    rows(page).getByRole("link", { name: /22 Example/ }),
  ).toHaveAttribute("href", /22%20Example/);
  await page.getByRole("button", { name: "Plan open days" }).click();
  await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
  await expect(events(page)).toContainText("Japan Airlines replacement");
  await expect(events(page)).not.toContainText("UA781");
  await expect(events(page)).toContainText("00:00–17:30");
  expect(await read(page, path + "/days")).toEqual(plan);
  const after = await org(page, path);
  expect(after.reservations).toHaveLength(2);
  expect(after.reservations).toContainEqual({
    ...home,
    details: {
      ...home.details,
      checkout: "2030-04-13",
      address: "22 Example Street, Tokyo",
    },
  });
  expect(after.expenses).toEqual(first.expenses);
  await page.goto(path + "/bookings/" + home.id);
  await expect(page.getByRole("article")).toContainText("3 nights");
  await expect(page.getByRole("article")).not.toContainText("20 Example");
});

test("F | scenario 4. A manual flight and two Gmail copies remain one logical ticket across reconnects", async ({
  page,
}) => {
  const path = tripPath((await create(page)).id);
  const mail = await mailbox(page, [
    outbound,
    { ...outbound, subject: "Fwd: " + outbound.subject },
  ]);
  await login(page, path + "/organizer");
  await add(page, "Flight", "My departure", "2030-04-09", "TRIP777");
  const saved = await org(page, path);
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await review(page, "flights");
    await expect(page.getByText(/1 already saved/)).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    expect(await org(page, path)).toEqual(saved);
  }
  expect(mail.consents).toBe(2);
});

test("E | scenario 5. Six travelers, two arrival times and two separately confirmed rooms share a budget", async ({
  page,
}) => {
  const path = tripPath(
    (
      await create(page, {
        ...tokyo,
        name: "Six friends in Tokyo",
      })
    ).id,
  );
  await login(page, path + "/organizer");
  await add(page, "Flight", "Flight A", tokyo.start_date, "GROUPA", "08:15");
  await add(page, "Flight", "Flight B", tokyo.start_date, "GROUPB", "16:45");
  for (const ref of ["ROOM1", "ROOM2"])
    await add(page, "Hotel", "Garden Hotel", tokyo.start_date, ref);
  await page.getByLabel("Budget (USD)").fill("1200.00");
  await button(page, "Set budget").click();
  await expect(button(page, "Edit budget")).toBeVisible();
  for (const price of ["215.15", "189.95"]) {
    await button(page, "Add expense").click();
    await form(page).getByLabel("Expense").fill("Shared suite");
    await form(page).getByLabel("Category").fill("Rooms");
    await form(page).getByLabel("Amount (USD)").fill(price);
    await button(page, "Save expense").click();
    await expect(form(page)).toBeHidden();
  }
  await page.reload();
  await expect(page.getByText("Remaining $794.90")).toBeVisible();
  await page.getByText("Spending by category").click();
  await expect(page.getByText("$405.10").first()).toBeVisible();
  const saved = await org(page, path);
  expect(saved.reservations.map((r) => r.reference)).toEqual([
    "GROUPA",
    "GROUPB",
    "ROOM1",
    "ROOM2",
  ]);
  expect(saved.expenses.map((e) => e.cents)).toEqual([21515, 18995]);
  await page.goto(path + "/itinerary");
  await expect(events(page).getByRole("link")).toHaveCount(4);
  await expect(events(page)).toContainText("08:15");
  await expect(events(page)).toContainText("16:45");
  const other = await page.request.get(base + path + "/organizer", {
    headers: { Authorization: "Bearer e2e-user-b" },
  });
  expect(other.status()).toBe(404);
});

test("C | scenario 6. Recover from choosing a similarly dated trip without deleting the only copy", async ({
  page,
}) => {
  const wrong = await create(page, {
    ...tokyo,
    name: "Osaka getaway",
    destination: "Osaka",
  });
  const right = await create(page, { ...tokyo, name: "Tokyo getaway" });
  const from = tripPath(wrong.id),
    to = tripPath(right.id);
  await mailbox(page, [house]);
  await login(page, from + "/organizer");
  const picker = page.getByRole("combobox", { name: "Switch trip" });
  await expect(picker).toHaveValue(wrong.id);
  await review(page, "all");
  await choose(page, 1);
  const original = (await org(page, from)).reservations[0];
  expect(original.reference).toBe("ROOM71");
  expect((await org(page, to)).reservations).toHaveLength(0);
  await picker.selectOption(right.id);
  await expect(page).toHaveURL(to + "/organizer");
  await expect(page.getByText("No reservations yet")).toBeVisible();
  await review(page, "stays");
  await choose(page, 1);
  const imported = (await org(page, to)).reservations[0];
  expect(imported.id).not.toBe(original.id);
  expect(imported).toEqual({ ...original, id: imported.id });
  await picker.selectOption(wrong.id);
  await expect(page).toHaveURL(from + "/organizer");
  await button(page, "Remove " + original.name).click();
  await button(page, "Remove booking").click();
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  expect((await org(page, from)).reservations).toHaveLength(0);
  expect((await org(page, to)).reservations).toEqual([imported]);
  await picker.selectOption("all");
  await expect(page).toHaveURL("/trips");
});

test.describe("F | scenario 7 on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  test("reloading mid-search, reconnecting after expiry and deselecting before import", async ({
    page,
  }) => {
    const path = tripPath((await create(page)).id);
    const mail = await mailbox(page, [house]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let blocked = false;
    await page.route(
      "https://gmail.googleapis.com/**",
      async (route) => {
        blocked = true;
        await gate;
        await route.abort();
      },
      { times: 1 },
    );
    await login(page, path + "/organizer");
    try {
      await review(page);
      await expect.poll(() => blocked).toBe(true);
      await expect(button(page, "Stop search")).toBeVisible();
      await page.reload();
    } finally {
      release();
    }
    await expect(button(page, "Import from Gmail")).toBeVisible();
    expect((await org(page, path)).reservations).toHaveLength(0);
    expect(mail.reads).toBe(0);
    mail.expired = true;
    await review(page);
    const status = page.getByRole("status");
    await expect(status).toContainText("session expired");
    await expect(status).not.toContainText("Do not echo");
    await button(page, "Connect Gmail").click();
    const check = page.getByRole("checkbox");
    await check.check();
    await expect(button(page, "Import selected (1)")).toBeEnabled();
    await check.uncheck();
    await expect(button(page, "Import selected (0)")).toBeDisabled();
    expect((await org(page, path)).reservations).toHaveLength(0);
    await choose(page, 1);
    expect(mail).toMatchObject({ consents: 3, reads: 1 });
    expect((await org(page, path)).reservations).toHaveLength(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
  for (const committed of [false, true]) {
    test(
      "the connection drops " +
        (committed ? "after commit" : "before commit") +
        " on a save without a code",
      async ({ page }) => {
        const path = tripPath((await create(page)).id);
        await login(page, path + "/organizer");
        let writes = 0;
        await page.route("**/api/v1" + path + "/organizer", async (route) => {
          if (route.request().method() !== "PUT" || ++writes > 1)
            return route.continue();
          if (committed)
            expect((await fetchForPage(route, page)).ok()).toBe(true);
          return route.abort("internetdisconnected");
        });
        await button(page, "Add reservation").click();
        const name = form(page).getByLabel("Reservation name");
        await name.fill("Kyoto shuttle");
        await form(page).getByLabel("Type").selectOption("Other");
        await form(page)
          .getByLabel("Date", { exact: true })
          .fill(tokyo.start_date);
        const save = button(page, "Save reservation");
        await save.click();
        await expect(form(page).getByRole("alert")).toBeVisible();
        await expect(name).toHaveValue("Kyoto shuttle");
        expect((await org(page, path)).reservations).toHaveLength(
          committed ? 1 : 0,
        );
        await save.click();
        if (committed) {
          await expect(rows(page)).toHaveCount(1);
          if (await save.isVisible()) await save.click();
        }
        await expect(form(page)).toBeHidden();
        await page.reload();
        await expect(rows(page)).toHaveCount(1);
        expect((await org(page, path)).reservations).toMatchObject([
          { name: "Kyoto shuttle", kind: "Other", date: tokyo.start_date },
        ]);
        expect(writes).toBe(2);
      },
    );
  }
});

test("D | only the destination clock flags activities after takeoff, never a distant airport's clock", async ({
  page,
}) => {
  const path = tripPath((await create(page)).id);
  await mailbox(page, [
    flight(
      "782",
      "Apr 10, 2030",
      "HND",
      "LAX",
      "10:10 AM",
      "Apr 10, 2030 11:45 AM",
    ),
  ]);
  await login(page, path + "/organizer?planning=1");
  await review(page, "flights");
  await choose(page, 1);
  await page.getByRole("button", { name: "Plan open days" }).click();
  await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
  const days: Day[] = await read(page, path + "/days");
  expect(days[0].activities).toHaveLength(0);
  await expect(events(page)).toContainText("07:10–24:00");
  await page
    .getByRole("button", { name: /Add activity/ })
    .first()
    .click();
  await form(page).getByLabel("Name the activity").fill("Departure lunch");
  await form(page).getByLabel("Start time").fill("10:15");
  await form(page).getByRole("button", { name: "Add activity" }).click();
  await expect(form(page)).toBeHidden();
  expect((await read(page, path + "/days"))[0].activities).toMatchObject([
    { name: "Departure lunch", start_time: "10:15", duration_minutes: 60 },
  ]);
  await expect(events(page)).toContainText(
    "Departure lunch at 10:15 overlaps travel. Try another day.",
  );
});
