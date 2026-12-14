import { test as base, devices, type Page, type Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mapsScript } from "./maps";
export * from "@playwright/test";

export const test = base.extend<{ diagnostics: void }>({
  userAgent: async ({ browserName }, provide) => {
    const desktop = {
      chromium: "Desktop Chrome",
      firefox: "Desktop Firefox",
      webkit: "Desktop Safari",
    };
    await provide(
      devices[desktop[browserName]].userAgent + " WaypointQA/" + randomUUID(),
    );
  },
  request: async ({ page }, provide) => provide(page.request),
  diagnostics: [
    async ({ page, context }, provide, info) => {
      const errors: string[] = [];
      const network: string[] = [];
      const consoleErrors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (entry) => {
        if (entry.type() === "error")
          consoleErrors.push(entry.text().slice(0, 400));
      });
      context.on("requestfailed", (request) => {
        network.push(
          request.method() +
            " " +
            new URL(request.url()).pathname +
            " " +
            request.failure()?.errorText,
        );
      });
      context.on("response", (response) => {
        if (response.status() >= 400)
          network.push(
            response.status() + " " + new URL(response.url()).pathname,
          );
      });
      await context.route("https://maps.googleapis.com/maps/api/js?**", (r) =>
        r.fulfill({ contentType: "application/javascript", body: mapsScript }),
      );
      await context.route("https://en.wikipedia.org/**", (r) =>
        r.fulfill({ json: {} }),
      );
      await provide();
      if (errors.length || network.length || consoleErrors.length) {
        await info.attach("diagnostics", {
          body: JSON.stringify({ errors, network, consoleErrors }),
          contentType: "application/json",
        });
      }
      if (errors.length) throw new Error(errors.join("\n"));
    },
    { auto: true },
  ],
});

// Firefox exposes the native UA to route.fetch even when the browser
// context uses an override. Preserve the test identity on proxy requests.
export async function fetchForPage(route: Route, page: Page) {
  return route.fetch({
    headers: {
      ...route.request().headers(),
      "user-agent": await page.evaluate(() => navigator.userAgent),
    },
  });
}
