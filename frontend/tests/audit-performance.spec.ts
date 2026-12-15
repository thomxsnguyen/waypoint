import { expect, test, type Page } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Organizer } from "../lib/types";
// Keep recording overhead and synthetic Gmail payloads out of the performance samples.
test.use({ trace: "off", screenshot: "off", video: "off" });

async function setup(page: Page) {
  const { id } = await create(page);
  const trip = "/trips/" + id;
  const path = trip + "/organizer";
  const original: Organizer = await read(page, path);
  const save = (data: unknown) =>
    page.request.put(base + path, { headers, data });
  return { trip, path, original, save };
}

test("a valid 500-row organizer stays writable after IDs are assigned", async ({
  page,
}) => {
  const { path, original, save } = await setup(page);
  // Optional references omitted. The server adds them and stable IDs, so
  // the response is larger than the valid request that created the rows.
  const reservations = Array.from({ length: 500 }, (_, i) => ({
    kind: "Hotel",
    name: "A" + i,
    date: tokyo.start_date,
  }));
  const first = await save({ ...original, reservations });
  expect(first.status()).toBe(200);
  const current: Organizer = await read(page, path);
  expect(current.reservations).toHaveLength(500);
  const next = { ...current, reservations: current.reservations.slice(1) };
  const deletion = await save(next);
  expect(deletion.status(), (await deletion.json()).error?.message).toBe(200);
  expect((await read(page, path)).reservations).toEqual(next.reservations);
});

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const rows = (page: Page) =>
  page.getByRole("region", { name: "Reservations" }).getByRole("article");
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const time = async (action: () => Promise<unknown>) => {
  const start = performance.now();
  await action();
  return Math.round(performance.now() - start);
};

function bookings(count: number): Organizer["reservations"] {
  return Array.from({ length: count }, (_, i) => {
    const date = "2030-04-" + (10 + (i % 5));
    const name = "Traveler " + (i + 1);
    const reference = "AUD" + String(i + 1).padStart(4, "0");
    if (i % 2 === 0)
      return {
        name,
        date,
        reference,
        kind: "Flight",
        details: {
          segments: [
            {
              origin: "SFO",
              destination: "LAX",
              flight_number: "UA123",
              airline: "United Airlines",
              departure_date: date,
              departure_time: "10:00",
              arrival_date: date,
              arrival_time: "11:30",
              cabin: "Economy",
            },
          ],
        },
      };
    return {
      name,
      date,
      reference,
      kind: "Hotel",
      details: {
        address: "11 Example Street",
        arrival_time: "15:00",
        provider: "Hyatt",
        total: "USD 230.10",
      },
    };
  });
}

test("oversized documents and 25 legs fail clearly and atomically", async ({
  page,
}, info) => {
  const { path, original, save } = await setup(page);
  const [leg] = bookings(1)[0].details!.segments!;
  const body = (n: number) => ({
    ...original,
    reservations: [
      { ...bookings(1)[0], details: { segments: Array(n).fill(leg) } },
    ],
  });
  const valid = await save(body(24));
  expect(valid.status()).toBe(200);
  const saved: Organizer = await read(page, path);
  const invalid = await save({ ...body(25), revision: saved.revision });
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).error.message).toContain("24");
  const tooLarge = { ...saved, reservations: bookings(10000) };
  const response = await save(tooLarge);
  expect([400, 413]).toContain(response.status());
  const { error } = await response.json();
  expect(error.message).toMatch(/2 MiB/);
  expect(await read(page, path)).toEqual(saved);
  await info.attach("oversize", {
    body: JSON.stringify({
      bytes: bytes(tooLarge),
      status: response.status(),
      error,
    }),
    contentType: "application/json",
  });
});

for (const count of [1, 10, 50, 100, 500]) {
  test(
    "booking pages and itinerary with " + count + " reservations",
    async ({ page, browserName }, info) => {
      test.setTimeout(120000);
      const { path, original, save } = await setup(page);
      const payload = { ...original, reservations: bookings(count) };
      const started = performance.now();
      const response = await save(payload);
      const seedMs = Math.round(performance.now() - started);
      expect(response.status(), (await response.json()).error?.message).toBe(
        200,
      );
      const saved: Organizer = await read(page, path);
      expect(saved.reservations).toMatchObject(payload.reservations);
      // Finish the trip card's mocked cross-origin request before navigating
      // away from My trips. WebKit can otherwise abort it during page.goto.
      const photo = page.waitForResponse("https://en.wikipedia.org/**/Tokyo");
      await login(page);
      expect(await (await photo).finished()).toBeNull();
      const calls = { get: 0, put: 0, completed: 0, failed: 0 };
      const apiMs: number[] = [];
      const url = base + path;
      page.on("request", (r) => {
        if (r.url() === url && r.method() === "GET") calls.get++;
        if (r.url() === url && r.method() === "PUT") calls.put++;
      });
      page.on("requestfinished", (r) => {
        if (r.url() === url && r.method() === "GET") {
          calls.completed++;
          apiMs.push(Math.round(r.timing().responseEnd));
        }
      });
      page.on("requestfailed", (r) => {
        if (r.url() === url) calls.failed++;
      });
      if (browserName === "chromium")
        await page.addInitScript(() => {
          const durations: number[] = [];
          Object.assign(window, { auditLongTasks: durations });
          new PerformanceObserver((list) => {
            durations.push(
              ...list.getEntries().map((e) => Math.round(e.duration)),
            );
          }).observe({ type: "longtask", buffered: true });
        });
      const loads: number[] = [];
      const tasks: number[] = [];
      for (let i = 0; i < 4; i++) {
        loads.push(
          await time(async () => {
            await page.goto(path);
            await page.waitForFunction(
              (n) =>
                document.querySelectorAll(
                  'section[aria-labelledby="reservations-heading"] article',
                ).length === n,
              count,
            );
            await button(page, "Add reservation").waitFor();
          }),
        );
        tasks.push(
          ...(await page.evaluate(
            () => Reflect.get(window, "auditLongTasks") ?? [],
          )),
        );
      }
      await expect(rows(page)).toHaveCount(count);
      const listCalls = { ...calls };
      const domNodes = await page.locator("*").count();
      const first = rows(page).first();
      const details = await time(async () => {
        await first.getByRole("link", { name: /View details/ }).click();
        await page.getByText("AUD0001", { exact: true }).waitFor();
      });
      const overview = await time(async () => {
        await page.getByRole("link", { name: "Your bookings" }).click();
        await page.waitForFunction(
          (n) =>
            document.querySelectorAll("#bookings .booking-row").length === n,
          count,
        );
      });
      const expectedEvents = payload.reservations
        .filter((booking) => booking.date === tokyo.start_date)
        .reduce((n, booking) => n + (booking.kind === "Flight" ? 2 : 1), 0);
      const planner = await time(async () => {
        await page.getByRole("link", { name: "Trip planner" }).click();
        await page.waitForFunction(
          (n) =>
            document.querySelectorAll(
              'section[aria-label="Day reservations"] a',
            ).length === n,
          expectedEvents,
        );
      });
      const day = page.getByRole("region", { name: "Day reservations" });
      await expect(day).toContainText("Takeoff from SFO · 10:00");
      await expect(day).toContainText("Landing at LAX · 11:30");
      await expect(day.getByRole("link", { name: /^Traveler 1 / })).toHaveCount(
        2,
      );
      expect(calls.put).toBe(0);
      expect(await read(page, path)).toEqual(saved);
      await info.attach("volume", {
        contentType: "application/json",
        body: JSON.stringify({
          count,
          seedMs,
          inputBytes: bytes(payload),
          storedBytes: bytes(saved),
          loads,
          domNodes,
          tasks,
          listCalls,
          details,
          overview,
          planner,
          calls,
          apiMs,
        }),
      });
    },
  );
}

async function draft(page: Page, title: string, kind = "Flight") {
  const form = page.getByRole("dialog");
  await button(page, "Add reservation").click();
  const required = await form.locator("input:required,select:required").count();
  if (kind !== "Flight") await form.getByLabel("Type").selectOption(kind);
  const name = form.getByLabel("Reservation name");
  await name.click();
  await name.fill(title);
  const date = form.getByLabel("Date", { exact: true });
  await date.click();
  await date.fill(tokyo.start_date);
  return required;
}

test("delayed and offline expense saves preserve bookings and cents", async ({
  page,
  context,
}, info) => {
  const { path, original, save } = await setup(page);
  const setupResult = await save({
    ...original,
    reservations: bookings(10),
    budget: 60030,
  });
  expect(setupResult.status()).toBe(200);
  const before: Organizer = await read(page, path);
  await login(page, path);
  const panel = page.getByRole("region", { name: "Trip budget" });
  const status = panel.getByRole("status");
  await expect(status).toHaveText("Remaining $600.30");
  const expense = async (name: string, amount: string) => {
    await button(page, "Add expense").click();
    await page.getByLabel("Expense", { exact: true }).fill(name);
    await page.getByLabel("Category").fill("Group");
    await page.getByLabel("Amount (USD)").fill(amount);
  };
  await expense("Room for six", "500.10");
  const submit = button(page, "Save expense");
  await context.setOffline(true);
  try {
    await submit.click();
    await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    await expect(page.getByLabel("Amount (USD)")).toHaveValue("500.10");
  } finally {
    await context.setOffline(false);
  }
  expect(await read(page, path)).toEqual(before);
  let writes = 0;
  await page.route(base + path, async (route) => {
    if (route.request().method() === "PUT") {
      writes++;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await route.continue();
  });
  const delayedMs = await time(async () => {
    await submit.dblclick();
    await expect(submit).toBeDisabled();
    await page.getByText("Remaining $100.20", { exact: true }).waitFor();
  });
  expect(writes).toBe(1);
  await expense("Train group pass", "100.20");
  await submit.click();
  await expect(status).toHaveText("Remaining $0.00");
  await panel.getByText("Spending by category").click();
  await expect(panel.locator("details")).toContainText("$600.30");
  await button(page, "Remove Train group pass").click();
  await expect(status).toHaveText("Remaining $100.20");
  expect(writes).toBe(3);
  await page.reload();
  await expect(status).toHaveText("Remaining $100.20");
  const after: Organizer = await read(page, path);
  expect(after.reservations).toEqual(before.reservations);
  expect(after.expenses).toEqual([
    { name: "Room for six", category: "Group", cents: 50010 },
  ]);
  expect(after.revision).toBe(before.revision + 3);
  await info.attach("expenses", {
    body: JSON.stringify({ delayedMs, writes }),
    contentType: "application/json",
  });
});

test("two tabs recover stale writes and update the open owner itinerary", async ({
  page,
  context,
}, info) => {
  const { path, trip } = await setup(page);
  await login(page, path);
  const other = await context.newPage();
  await login(other, path);
  await draft(page, "First flight");
  await draft(other, "Second room", "Hotel");
  await button(page, "Save reservation").click();
  await expect(rows(page)).toHaveCount(1);
  const save = button(other, "Save reservation");
  await save.click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText(
    "Another tab updated",
  );
  await expect(other.getByLabel("Reservation name")).toHaveValue("Second room");
  await expect(rows(other)).toHaveCount(1);
  const events = page.getByRole("region", { name: "Day reservations" });
  await page.goto(trip + "/itinerary");
  await expect(events).toContainText("First flight");
  const liveMs = await time(async () => {
    await save.click();
    await expect(rows(other)).toHaveCount(2);
    await page.bringToFront();
    await expect(events.getByText("Second room")).toBeVisible({
      timeout: 3000,
    });
  });
  await expect(events.getByRole("link")).toHaveCount(2);
  const reloadMs = await time(async () => {
    await page.reload();
    await events.getByText("Second room").waitFor();
  });
  await expect(events.getByRole("link")).toHaveCount(2);
  expect(
    (await read(page, path)).reservations.map((r: { name: string }) => r.name),
  ).toEqual(["First flight", "Second room"]);
  await other.close();
  await info.attach("two-tabs", {
    body: JSON.stringify({ liveMs, reloadMs }),
    contentType: "application/json",
  });
});

test.describe("synthetic Gmail timings", () => {
  test("provider recovery, approval and twenty idempotent repeat searches", async ({
    page,
  }, info) => {
    const { path } = await setup(page);
    const messages = [
      [
        "Your flight itinerary",
        "Confirmation code: UA123X\nUA 123 SFO to LAX Apr 10, 2030 09:00 - 10:30",
      ],
      [
        "Your hotel reservation",
        "Hotel name: Hill House\nCheck-in: Apr 10, 2030. Check-out: Apr 12, 2030. Confirmation code: HOTEL2",
      ],
      [
        "Re: Your hotel reservation",
        "Check-in: Apr 10, 2030. Check-out: Apr 12, 2030. Confirmation code: HOTEL2",
      ],
      ["Travel newsletter", "Unrelated offers"],
    ];
    let unavailable = true;
    const identityAttempts: boolean[] = [];
    let lists = 0,
      reads = 0,
      writes = 0;
    page.on("request", (r) => {
      if (r.url() === base + path && r.method() === "PUT") writes++;
    });
    await page.route(
      /^https:\/\/accounts\.google\.com\/gsi\/client(?:\?retry=\d+)?$/,
      (route) => {
        identityAttempts.push(!unavailable);
        return unavailable
          ? route.abort()
          : route.fulfill({
              contentType: "application/javascript",
              body: 'window.google=window.google||{};window.google.accounts={oauth2:{initTokenClient(o){return {requestAccessToken(){o.callback({access_token:"fixture",expires_in:3600})}}}}};',
            });
      },
    );
    await page.route("https://gmail.googleapis.com/**", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").pop()!;
      if (id === "messages") {
        lists++;
        return route.fulfill({
          json: { messages: messages.map((_, i) => ({ id: String(i) })) },
        });
      }
      reads++;
      const [subject, body] = messages[+id];
      return route.fulfill({
        json: {
          id,
          payload: {
            headers: [
              { name: "Subject", value: subject },
              { name: "From", value: "test@example.test" },
            ],
            mimeType: "text/plain",
            body: { data: Buffer.from(body).toString("base64url") },
          },
        },
      });
    });
    await login(page, path);
    const open = button(page, "Import from Gmail");
    const connect = button(page, "Connect Gmail");
    const outage = await time(async () => {
      await open.click();
      await page.getByText(/Google sign-in couldn’t load/).waitFor();
    });
    await expect(connect).toBeDisabled();
    expect([lists, reads, writes]).toEqual([0, 0, 0]);
    unavailable = false;
    await page.reload();
    await open.waitFor();
    const start = performance.now();
    await open.click();
    await expect(connect).toBeEnabled();
    expect(identityAttempts).toEqual([false, true]);
    const scan = await time(async () => {
      await connect.click();
      await page
        .getByText(/4 emails checked · 2 new bookings.*Select/)
        .waitFor();
    });
    const matches = page.getByRole("checkbox");
    await expect(matches).toHaveCount(2);
    for (const row of await matches.all()) await row.check();
    const approval = await time(async () => {
      await button(page, "Import selected (2)").click();
      await page.getByText("Saved to your trip.").waitFor();
    });
    const total = Math.round(performance.now() - start);
    const repeat: number[] = [];
    for (let i = 0; i < 20; i++) {
      repeat.push(
        await time(async () => {
          await (i ? button(page, "Search Gmail") : open).click();
          await page.getByText(/4 emails checked · 2 already saved/).waitFor();
        }),
      );
      await expect(matches).toHaveCount(0);
    }
    expect([lists, reads, writes]).toEqual([21, 4, 1]);
    const saved: Organizer = await read(page, path);
    expect(saved.reservations).toMatchObject([
      { kind: "Flight", reference: "UA123X", date: tokyo.start_date },
      { kind: "Hotel", reference: "HOTEL2", date: tokyo.start_date },
    ]);
    await info.attach("gmail", {
      body: JSON.stringify({
        outage,
        scan,
        approval,
        total,
        repeat,
        lists,
        reads,
        writes,
      }),
      contentType: "application/json",
    });
  });
});

for (const size of [10, 500]) {
  test(
    "manual create, edit and remove at " + size + " existing bookings",
    async ({ page, context, browserName }, info) => {
      test.setTimeout(180000);
      const { trip, path, original, save } = await setup(page);
      expect(
        (await save({ ...original, reservations: bookings(size) })).status(),
      ).toBe(200);
      const initial: Organizer = await read(page, path);
      await login(page, path);
      await expect(rows(page)).toHaveCount(size);
      const planner = await context.newPage();
      await login(planner, trip + "/itinerary");
      const events = planner.getByRole("region", { name: "Day reservations" });
      await expect(events).toContainText("Takeoff from SFO");
      await page.bringToFront();
      const cdp =
        browserName === "chromium"
          ? await context.newCDPSession(page)
          : undefined;
      const heap: number[] = [];
      const collect = async () => {
        if (!cdp) return;
        await cdp.send("HeapProfiler.collectGarbage");
        heap.push((await cdp.send("Runtime.getHeapUsage")).usedSize);
      };
      await page.evaluate(() => {
        Reflect.set(window, "pointers", 0);
        document.addEventListener("pointerdown", () =>
          Reflect.set(window, "pointers", Reflect.get(window, "pointers") + 1),
        );
      });
      const clicks = () =>
        page.evaluate<number>(() => Reflect.get(window, "pointers"));
      const apiMs: number[] = [];
      const payloadSizes: number[] = [];
      page.on("requestfinished", (r) => {
        if (r.method() === "PUT" && r.url() === base + path) {
          apiMs.push(Math.round(r.timing().responseEnd));
          payloadSizes.push(r.postDataBuffer()?.length ?? 0);
        }
      });
      const actions = [];
      const cycles = size === 10 ? 20 : 4;
      await collect();
      for (let i = 0; i < cycles; i++) {
        const kind = i % 2 ? "Hotel" : "Flight";
        const title = "Example " + kind + " " + i;
        const edited = "Updated " + title;
        const start = await clicks();
        const began = performance.now();
        const required = await draft(page, title, kind);
        const saveStart = performance.now();
        const [creation, sync] = await Promise.all([
          time(async () => {
            await button(page, "Save reservation").click();
            await page.getByText(title, { exact: true }).waitFor();
          }),
          time(() =>
            events.getByText(title, { exact: true }).waitFor({ timeout: 5000 }),
          ),
        ]);
        const total = Math.round(saveStart - began) + creation;
        const pointers = (await clicks()) - start;
        expect(required).toBe(2);
        await button(page, "Edit " + title).click();
        await page.getByLabel("Reservation name").fill(edited);
        const edit = await time(async () => {
          await button(page, "Save changes").click();
          await page.getByText(edited, { exact: true }).waitFor();
        });
        await expect(page.getByText(title, { exact: true })).toHaveCount(0);
        await expect(events.getByText(edited, { exact: true })).toHaveCount(1);
        await expect(events.getByText(title, { exact: true })).toHaveCount(0);
        await button(page, "Remove " + edited).click();
        const deletion = await time(async () => {
          await button(page, "Remove booking").click();
          await rows(page)
            .getByText(edited, { exact: true })
            .waitFor({ state: "detached" });
        });
        await expect(rows(page)).toHaveCount(size);
        await expect(events.getByText(edited, { exact: true })).toHaveCount(0);
        actions.push({
          kind,
          total,
          sync,
          creation,
          edit,
          deletion,
          required,
          pointers,
        });
        if (i === 1 || i === 9 || i === cycles - 1) await collect();
      }
      await planner.close();
      const final: Organizer = await read(page, path);
      expect(final).toEqual({
        ...initial,
        revision: initial.revision + 3 * cycles,
      });
      expect(apiMs).toHaveLength(3 * cycles);
      await info.attach("operations", {
        body: JSON.stringify({ size, actions, apiMs, payloadSizes, heap }),
        contentType: "application/json",
      });
    },
  );
}

test("100 sequential organizer revisions preserve every booking ID and expense", async ({
  page,
}, info) => {
  const { path, original, save } = await setup(page);
  const first = await save({
    ...original,
    reservations: bookings(100),
    expenses: [{ name: "Room", category: "Group", cents: 5010 }],
  });
  expect(first.status()).toBe(200);
  const initial: Organizer = await read(page, path);
  let current = initial;
  const durations: number[] = [];
  for (let i = 0; i < 100; i++) {
    const reservations = current.reservations.map((r, k) =>
      k === i ? { ...r, reference: "REVISED-" + i } : r,
    );
    durations.push(
      await time(async () => {
        const response = await save({ ...current, reservations });
        expect(response.status()).toBe(200);
        current = (await response.json()).data;
      }),
    );
    expect(current.revision).toBe(initial.revision + i + 1);
  }
  expect(await read(page, path)).toEqual({
    ...initial,
    revision: initial.revision + 100,
    reservations: initial.reservations.map((r, i) => ({
      ...r,
      reference: "REVISED-" + i,
    })),
  });
  await info.attach("revisions", {
    body: JSON.stringify({ durations }),
    contentType: "application/json",
  });
});

test("a slow booking save blocks duplicate submissions and retains a map link", async ({
  page,
  browserName,
  context,
}, info) => {
  const { path, original, save } = await setup(page);
  expect(
    (await save({ ...original, reservations: bookings(50) })).status(),
  ).toBe(200);
  await login(page, path);
  await draft(page, "Group villa", "Hotel");
  const address = "101 Example Lane, Tokyo";
  await page.getByLabel("Address", { exact: true }).fill(address);
  let writes = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url() === base + path) writes++;
  });
  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 350,
      downloadThroughput: 1500000 / 8,
      uploadThroughput: 750000 / 8,
    });
  } else {
    await page.route(base + path, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 350));
      await route.continue();
    });
  }
  const submit = button(page, "Save reservation");
  const link = page.getByRole("link", {
    name: "Open " + address + " in Google Maps",
  });
  const slowSave = await time(async () => {
    await submit.dblclick();
    await expect(submit).toBeDisabled();
    await expect(link).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(address),
    );
  });
  await expect(rows(page)).toHaveCount(51);
  expect(writes).toBe(1);
  const persisted: Organizer = await read(page, path);
  expect(
    persisted.reservations.filter((r) => r.name === "Group villa"),
  ).toHaveLength(1);
  await info.attach("slow", {
    body: JSON.stringify({ slowSave, writes }),
    contentType: "application/json",
  });
});
