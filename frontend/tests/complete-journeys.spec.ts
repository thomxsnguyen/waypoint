import {
  test,
  expect,
  fetchForPage,
  type Locator,
  type Page,
} from "./fixtures/test";
import { read, login } from "./fixtures/traveler";
import type { Day } from "../lib/types";

test.use({ video: "on", trace: "on" });
const goal = "I want to go to Tokyo for 5 days. Plan everything for me.";
const timeline = (page: Page) =>
  page.getByRole("region", { name: "Daily itinerary" });
const button = (page: Page, name: RegExp) => page.getByRole("button", { name });
async function begin(page: Page, mobile = false, lastMinute = false) {
  const start = performance.now();
  const answers = lastMinute
    ? ["Tokyo tomorrow for one day, solo, from LA"]
    : [goal, "LA", "April 10, 2027", "1"];
  const questions = [
    "Where will you be traveling from?",
    "When would you like your trip to start?",
    "How many people are traveling?",
  ];
  const activate = (l: Locator) => (mobile ? l.tap() : l.click());
  let index = 0;
  await page.route("**/api/v1/planner-chat", async (route) => {
    const { message, today } = route.request().postDataJSON();
    expect(message).toBe(answers[index]);
    const next = new Date(Date.parse(today) + 86400000)
      .toISOString()
      .slice(0, 10);
    const ready = ++index === answers.length;
    const brief = {
      destination: "Tokyo",
      origin: "Los Angeles",
      start: lastMinute ? next : "2027-04-10",
      end: lastMinute ? next : "2027-04-14",
      days: lastMinute ? 1 : 5,
      travelers: 1,
      companion: "Solo",
      timezone: "Asia/Tokyo",
    };
    await route.fulfill({
      json: {
        data: { ready, brief, question: ready ? "" : questions[index - 1] },
      },
    });
  });
  await page.goto("/");
  await activate(page.getByRole("link", { name: /Start planning/ }));
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  const latencies = [];
  for (const [i, message] of answers.entries()) {
    if (mobile) await input.tap();
    await input.fill(message);
    const sent = performance.now();
    await activate(button(page, /Send message/));
    if (i < answers.length - 1)
      await expect(
        page.getByRole("heading", { name: questions[i] }),
      ).toBeVisible();
    else await expect(button(page, /Plan My Trip/)).toBeVisible();
    latencies.push(Math.round(performance.now() - sent));
  }
  expect(index).toBe(answers.length);
  await activate(button(page, /Plan My Trip/));
  await activate(button(page, /Sign in as traveler A/));
  return { start, latencies, submitted: performance.now(), activate };
}
async function saved(page: Page, days: number) {
  await expect(timeline(page).getByRole("listitem")).toHaveCount(2);
  const trips = await read(page, "/trips");
  expect(trips).toHaveLength(1);
  const trip = trips[0];
  expect(trip).toMatchObject({
    name: "Tokyo trip",
    planned_days: days,
    timezone: "Asia/Tokyo",
  });
  const all: Day[] = await read(page, "/trips/" + trip.id + "/days");
  expect(all).toHaveLength(days);
  for (const day of all) {
    expect(day.activities).toHaveLength(2);
    expect(new Set(day.activities.map((a) => a.saved_place_id)).size).toBe(2);
    expect(day.activities[0].start_time).toMatch(/^09:00/);
  }
  return { trip, all };
}
for (const mobile of [false, true]) {
  test.describe(mobile ? "I · touch only" : "A · desktop", () => {
    test.use({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1366, height: 768 },
      hasTouch: mobile,
    });
    test("lazy traveler plans five days, checks the last day and returns to a saved trip", async ({
      page,
    }, info) => {
      const { activate, start, submitted, latencies } = await begin(
        page,
        mobile,
      );
      await expect(
        timeline(page)
          .getByText("Tokyo National Museum", { exact: true })
          .first(),
      ).toBeVisible();
      const end = performance.now();
      await info.attach("generation", {
        body: JSON.stringify({
          intakeMs: latencies,
          totalMs: Math.round(end - start),
          generateMs: Math.round(end - submitted),
        }),
        contentType: "application/json",
      });
      const { trip } = await saved(page, 5);
      expect(trip.start_date).toBe("2027-04-10");
      await activate(button(page, /Day 5 ·/));
      await expect(button(page, /Day 5 ·/)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await activate(page.getByRole("link", { name: /All trips/ }));
      await expect(page.getByText("5 of 5 days planned")).toBeVisible();
      await activate(page.getByRole("link", { name: /Open trip/ }));
      await activate(page.getByRole("link", { name: /Open itinerary/ }));
      await saved(page, 5);
      await info.attach("itinerary", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    });
  });
}
test("F · a one-day last-minute trip survives closing the tab and signing back in", async ({
  page,
  context,
}) => {
  await begin(page, false, true);
  const { trip } = await saved(page, 1);
  const today = await page.evaluate(() =>
    new Date().toLocaleDateString("sv-SE"),
  );
  expect(trip.start_date).toEqual(
    new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10),
  );
  await page.close();
  const reopened = await context.newPage();
  await login(reopened);
  await reopened.getByRole("link", { name: /Tokyo trip/ }).click();
  await reopened.getByRole("link", { name: "Trip planner" }).click();
  await saved(reopened, 1);
});
test("refresh during generation resumes unfinished days without duplicating saved stops", async ({
  page,
}) => {
  let calls = 0;
  let release!: () => void;
  const paused = new Promise<void>((done) => (release = done));
  await page.route("**/days/*/generate-plan", async (route) => {
    if (++calls !== 2) return route.continue();
    await paused;
    await route.abort().catch(() => {
      /* reload cancelled the request */
    });
  });
  await begin(page);
  await expect(page.getByText("Planning day 2 of 5")).toBeVisible();
  await expect.poll(() => calls).toBe(2);
  await page.reload();
  release();
  await saved(page, 5);
  expect(calls).toBe(6);
});
test("a lost trip-create response can be retried without a second trip", async ({
  page,
}) => {
  await page.route(
    "**/api/v1/trips",
    async (route) => {
      const created = await fetchForPage(route, page);
      expect(created.status()).toBe(201);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await begin(page, false, true);
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  expect(await read(page, "/trips")).toHaveLength(1);
  await button(page, /Try again/).click();
  await saved(page, 1);
});
