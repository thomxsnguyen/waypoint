// Read-only measurements of the local Docker build. Each load has a new cache.
import { chromium, expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
const browser = await chromium.launch();
const samples = [];
try {
  for (const slow of [false, true]) {
    for (let i = 0; i < (slow ? 3 : 5); i++) {
      const page = await browser.newPage({
        viewport: { width: 1366, height: 768 },
      });
      const cdp = await page.context().newCDPSession(page);
      if (slow) {
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: 1500000 / 8,
          uploadThroughput: 750000 / 8,
        });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      }
      await page.addInitScript(() => {
        const state = { lcp: 0, cls: 0, long: [] as number[] };
        Object.assign(window, { state });
        for (const type of [
          "largest-contentful-paint",
          "layout-shift",
          "longtask",
        ]) {
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              if (type === "largest-contentful-paint") state.lcp = e.startTime;
              if (
                type === "layout-shift" &&
                "hadRecentInput" in e &&
                !e.hadRecentInput &&
                "value" in e
              )
                state.cls += Number(e.value);
              if (type === "longtask") state.long.push(e.duration);
            }
          }).observe({ type, buffered: true });
        }
      });
      const failures: string[] = [];
      page.on("response", (r) => {
        if (r.status() >= 400) failures.push(new URL(r.url()).pathname);
      });
      await page.goto("http://localhost:3000/");
      await expect(
        page.getByRole("link", { name: /Start planning/ }),
      ).toBeVisible();
      await page.waitForFunction(
        () =>
          performance
            .getEntriesByType("resource")
            .some((r) => r.name.endsWith("/travel/paris.webp")) &&
          Reflect.get(window, "state").lcp > 0,
      );
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations === 1)
            .map((a) => a.finished),
        );
      });
      await page.keyboard.press("Tab");
      const sample = await page.evaluate(() => {
        const entries = performance.getEntriesByType(
          "resource",
        ) as PerformanceResourceTiming[];
        const gallery = entries.filter((r) => r.name.endsWith(".webp"));
        return {
          ...Reflect.get(window, "state"),
          load: performance.getEntriesByType("navigation")[0].duration,
          resources: entries.length,
          photos: gallery.map((r) => [
            new URL(r.name).pathname,
            r.encodedBodySize,
          ]),
        };
      });
      samples.push({ slow, ...sample, failures });
      if (i === 0)
        await page.screenshot({
          path: "../qa-evidence/guest/" + (slow ? "slow" : "normal") + ".png",
        });
      await page.close();
    }
  }
  writeFileSync(
    "../qa-evidence/local-load.json",
    JSON.stringify(samples, null, 2) + "\n",
  );
  console.log(
    samples.map((s) => [
      s.slow,
      s.load,
      s.lcp,
      s.cls,
      s.photos.length,
      s.failures.length,
    ]),
  );
} finally {
  await browser.close();
}
