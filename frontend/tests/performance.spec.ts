import { test, expect, type Page } from "./fixtures/test";
import { base, headers, read, create, tokyo, login } from "./fixtures/traveler";
import type { Day } from "../lib/types";

const clock = (page: Page) => page.evaluate(() => performance.now());
const timeline = (page: Page) =>
  page.getByRole("region", { name: "Daily itinerary" });
const measure = async (fn: () => Promise<unknown>) => {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
};
for (const constrained of [false, true]) {
  test(
    constrained
      ? "slow link with 4x CPU slowdown"
      : "normal link, repeated loads and edits",
    async ({ page, context }, info) => {
      test.setTimeout(180000);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("Network.enable");
      if (constrained) {
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: 1500000 / 8,
          uploadThroughput: 750000 / 8,
        });
      }
      await page.addInitScript(() => {
        const state = {
          lcp: 0,
          cls: 0,
          tasks: [] as number[],
          events: [] as number[],
        };
        Object.assign(window, { measurement: state });
        for (const type of [
          "largest-contentful-paint",
          "longtask",
          "layout-shift",
          "event",
        ]) {
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              if (type === "largest-contentful-paint") state.lcp = e.startTime;
              if (type === "longtask") state.tasks.push(e.duration);
              if (
                type === "layout-shift" &&
                "hadRecentInput" in e &&
                !e.hadRecentInput &&
                "value" in e
              )
                state.cls += Number(e.value);
              if (type === "event" && "interactionId" in e && e.interactionId)
                state.events.push(e.duration);
            }
          }).observe({
            type,
            buffered: true,
            durationThreshold: 16,
          } as PerformanceObserverInit);
        }
      });
      let requests = 0,
        failed = 0,
        aborted = 0;
      const api: number[] = [];
      const requestsByPath: Record<string, number> = {};
      page.on("request", (r) => {
        requests++;
        if (r.url().startsWith(base)) {
          const path = r.method() + " " + new URL(r.url()).pathname;
          requestsByPath[path] = (requestsByPath[path] || 0) + 1;
        }
      });
      page.on("requestfailed", (r) => {
        if (r.failure()?.errorText.includes("ABORTED")) aborted++;
        else failed++;
      });
      page.on("response", (r) => {
        if (r.status() >= 400) failed++;
      });
      page.on("requestfinished", (r) => {
        if (!r.url().startsWith(base)) return;
        const elapsed = r.timing().responseEnd;
        if (elapsed >= 0) api.push(Math.round(elapsed));
      });
      const loads = [];
      for (let i = 0; i < (constrained ? 1 : 3); i++) {
        await page.goto("/", { timeout: 90000 });
        await page
          .getByRole("img", { name: /lantern-lit/ })
          .evaluate((node) => (node as HTMLImageElement).decode());
        await page.waitForFunction(
          () => Reflect.get(window, "measurement").lcp > 0,
        );
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          );
        });
        loads.push(
          await page.evaluate(() => ({
            ...Reflect.get(window, "measurement"),
            load: performance.getEntriesByType("navigation")[0].duration,
          })),
        );
      }

      const start = performance.now();
      const trip = await create(page);
      const createMs = Math.round(performance.now() - start);
      const dashboardMs = await measure(async () => {
        await login(page);
        await expect(page.getByRole("link", { name: /Open trip/ })).toBeVisible(
          { timeout: 40000 },
        );
      });
      const overviewMs = await measure(async () => {
        await page.getByRole("link", { name: /Open trip/ }).click();
        await expect(
          page.getByRole("link", { name: /Open itinerary/ }),
        ).toBeVisible({ timeout: 30000 });
      });
      const itineraryMs = await measure(async () => {
        await page.getByRole("link", { name: /Open itinerary/ }).click();
        await expect(page.getByText("A fresh day, all yours.")).toBeVisible({
          timeout: 30000,
        });
      });
      const dialog = page.getByRole("dialog");
      const add = timeline(page).getByRole("button", { name: "Add activity" });
      const feedbackMs = await measure(async () => {
        await add.click();
        await expect(dialog).toBeVisible();
      });
      await dialog.getByLabel("Name the activity").fill("Tea and cake");
      const saveMs = await measure(async () => {
        await dialog.getByRole("button", { name: "Add activity" }).click();
        await expect(timeline(page).getByText("Tea and cake")).toBeVisible();
      });
      const heap = async () => {
        await cdp.send("HeapProfiler.collectGarbage");
        const { metrics } = await cdp.send("Performance.getMetrics");
        return metrics.find((m) => m.name === "JSHeapUsedSize")?.value;
      };
      const memory = [await heap()];
      const switches = [];
      for (let i = 0; i < (constrained ? 4 : 20); i++) {
        const start = await clock(page);
        await page
          .getByRole("button", { name: i % 2 ? /Day 1 ·/ : /Day 2 ·/ })
          .click();
        await expect(
          page.getByText(i % 2 ? "Tea and cake" : "A fresh day, all yours."),
        ).toBeVisible();
        switches.push(Math.round((await clock(page)) - start));
      }
      memory.push(await heap());
      const workspace = await page.evaluate(() =>
        Reflect.get(window, "measurement"),
      );
      const days: Day[] = await read(page, "/trips/" + trip.id + "/days");
      expect(days[0].activities).toHaveLength(1);
      await info.attach("profile", {
        body: JSON.stringify({
          constrained,
          loads,
          createMs,
          dashboardMs,
          overviewMs,
          itineraryMs,
          feedbackMs,
          saveMs,
          switches,
          workspace,
          memory,
          requests,
          requestsByPath,
          failed,
          aborted,
          api,
        }),
        contentType: "application/json",
      });
      expect(failed).toBe(0);
    },
  );
}
test("51 trips, pagination, 30 days and 120 activities", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  for (let i = 0; i < 50; i++)
    await create(page, {
      ...tokyo,
      name: "Weekend " + i,
      start_date: "2025-05-01",
      end_date: "2025-05-02",
    });
  const trip = await create(page, {
    ...tokyo,
    name: "Month in Japan",
    end_date: "2030-05-09",
  });
  const days: Day[] = await read(page, "/trips/" + trip.id + "/days");
  expect(days).toHaveLength(30);
  const seed = [];
  for (const [i, day] of days.entries()) {
    for (let j = 0; j < 4; j++) {
      seed.push(
        await measure(async () => {
          const response = await page.request.post(
            base + "/days/" + day.id + "/activities",
            {
              headers,
              data: {
                name: "Walk " + (i + 1) + "." + j,
                duration_minutes: 60,
                notes: "Meet at the station",
              },
            },
          );
          expect(response.status()).toBe(201);
        }),
      );
    }
  }
  const cards = page.getByRole("link", { name: /Open trip/ });
  const first = await measure(async () => {
    await login(page);
    await expect(cards).toHaveCount(50);
  });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await expect(cards).toHaveCount(1);
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(cards).toHaveCount(50);
  await next.click();
  await expect(cards).toContainText(["30 of 30 days planned"]);
  await cards.click();
  const render = await measure(async () => {
    await page.getByRole("link", { name: /Open itinerary/ }).click();
    await expect(timeline(page).getByRole("listitem")).toHaveCount(4);
  });
  const last = await measure(async () => {
    await page.getByRole("button", { name: /Day 30 ·/ }).click();
    await expect(timeline(page).getByText("Walk 30.3")).toBeVisible();
  });
  const check: Day[] = await read(page, "/trips/" + trip.id + "/days");
  expect(check.flatMap((day) => day.activities)).toHaveLength(120);
  await info.attach("large", {
    body: JSON.stringify({ first, render, last, seed }),
    contentType: "application/json",
  });
});
