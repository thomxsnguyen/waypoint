import { test, expect, type Page } from "./fixtures/test";
import { create, login, tokyo, read } from "./fixtures/traveler";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
test("landing navigation, Kyoto sample, route ordering, later start and keyboard map", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Sample itinerary" }).click();
  await expect(page).toHaveURL(/#fieldnotes/);
  await expect(page.getByText(/Estimated walking/)).toContainText("25 minutes");
  await button(page, "Original order").click();
  await expect(page.getByText(/Estimated walking/)).not.toContainText(
    "25 minutes",
  );
  await button(page, "Stop 2: Maruyama Park").press("Enter");
  await expect(
    page.getByRole("button", { name: /Maruyama Park.*50 min/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Leave 30 minutes later").check();
  await button(page, "Shorter walk").click();
  await expect(
    page.getByRole("button", { name: /09:30.*Kiyomizu/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Yasaka.*40 min/ }).click();
  await expect(button(page, "Stop 2: Yasaka Pagoda")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("link", { name: /My trips/ }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page).toHaveURL(/\/trips$/);
  await page.goBack();
  await expect(page).toHaveURL(/#fieldnotes/);
  await expect(
    page.getByRole("heading", { name: /Less planning/ }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/trips$/);
});
test("gallery changes its caption with the image and honors reduced motion", async ({
  page,
}) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.getByRole("img", { name: /lantern-lit/ })).toBeVisible();
  await expect(page.locator('img[src^="/travel/"]')).toHaveCount(2);
  await page.clock.fastForward(6500);
  await expect(page.getByText("Paris, France")).toBeVisible();
  await expect(page.getByRole("img", { name: /Eiffel/ })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  await page.clock.fastForward(13000);
  await expect(page.getByText("Paris, France")).toBeVisible();
});
test("legal links include provider terms and a way back", async ({ page }) => {
  await page.goto("/terms");
  await expect(
    page.getByRole("link", { name: "Google Terms of Service" }),
  ).toHaveAttribute("href", "https://policies.google.com/terms");
  await page.getByRole("link", { name: /Privacy policy/ }).click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Clerk Privacy Policy" }),
  ).toHaveAttribute("href", /^https:\/\/clerk.com\//);
  await page.getByRole("link", { name: /waypoint/i }).click();
  await expect(page).toHaveURL(/\/trips$/);
});
test("first trip, New trip and returning from onboarding", async ({ page }) => {
  await login(page);
  for (const name of [/Plan your first trip/, /New trip/]) {
    await page.getByRole("link", { name }).click();
    await expect(
      page.getByRole("textbox", { name: "Message Waypoint" }),
    ).toBeEditable();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "My trips" })).toBeVisible();
  }
});
test("dashboard filters dates and drafts, cancels out-of-order searches and handles emoji", async ({
  page,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  await create(page, {
    ...tokyo,
    start_date: "2004-01-01",
    end_date: "2004-01-01",
    name: "Paris 🥐",
    destination: "Paris",
  });
  await create(page, {
    ...tokyo,
    start_date: today,
    end_date: today,
    timezone: "UTC",
    name: "Lisboa",
    destination: "Lisbon",
  });
  await create(page, tokyo);
  await page.route("https://en.wikipedia.org/**/Tokyo", (r) =>
    r.fulfill({
      json: {
        coordinates: {},
        thumbnail: { source: "https://upload.wikimedia.org/a.webp" },
      },
    }),
  );
  await page.route("https://upload.wikimedia.org/**", (r) =>
    r.fulfill({ path: "public/travel/kyoto-1600.webp" }),
  );
  await login(page);
  const cards = page.getByRole("link", { name: /Open trip/ });
  await expect(cards).toHaveCount(3);
  await expect(
    cards.filter({ hasText: tokyo.name }).locator("img"),
  ).toHaveJSProperty("complete", true);
  await expect(cards.filter({ hasText: "Lisboa" }).locator("img")).toHaveCount(
    0,
  );
  for (const [label, items] of Object.entries({
    Past: ["Paris 🥐"],
    Upcoming: [tokyo.name],
    "In progress": ["Lisboa"],
    Draft: ["Lisboa", tokyo.name, "Paris 🥐"],
    "All trips": ["Lisboa", tokyo.name, "Paris 🥐"],
  })) {
    await page.getByLabel("Travel dates").selectOption(label);
    await expect(cards).toHaveCount(items.length);
    for (const name of items)
      await expect(cards.filter({ hasText: name })).toBeVisible();
  }
  const search = page.getByRole("searchbox");
  await search.fill("Lisbon");
  await expect(cards).toHaveCount(1);
  await search.fill("🥐");
  await expect(cards).toContainText(["Paris 🥐"]);
  await search.fill("nothing here");
  await expect(page.getByText(/No matching trips/)).toBeVisible();
  await search.fill("Tokyo");
  await search.fill("  ");
  await expect(cards).toHaveCount(3);
});
test("G · tab and account changes, edit guards, cancel and delete only one trip", async ({
  page,
  context,
}) => {
  const trip = await create(page);
  await create(page, { ...tokyo, name: "Keep this" });
  await login(page);
  await page.getByRole("link", { name: /Spring/ }).click();
  await button(page, "Edit trip").click();
  const name = page.getByLabel("Trip name");
  await name.fill("");
  await button(page, "Save trip").click();
  await expect(name).toHaveJSProperty("value", "");
  expect(
    await name.evaluate((n) => (n as HTMLInputElement).validity.valueMissing),
  ).toBe(true);
  await name.fill("A".repeat(160));
  await expect(name).toHaveValue("A".repeat(120));
  await page.getByLabel("End date").fill("2030-04-09");
  await button(page, "Save trip").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(page, "Edit trip").click();
  await expect(name).toHaveValue(tokyo.name);
  await page.getByLabel("Time zone").fill("Somewhere/Fake");
  await button(page, "Save trip").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    /time zone/,
  );
  await button(page, "Cancel").click();
  const other = await context.newPage();
  await login(other, page.url());
  await button(other, "Edit trip").click();
  await button(page, "Edit trip").click();
  await name.fill("京都 🍡");
  await page.getByLabel(/Description/).fill("Tea, temples");
  await button(page, "Save trip").click();
  await expect(page.getByRole("heading", { name: "京都 🍡" })).toBeVisible();
  await other.getByLabel("Trip name").fill("Outdated");
  await button(other, "Save trip").click();
  await expect(other.getByRole("main").getByRole("alert")).toContainText(
    "another tab",
  );
  await other.close();
  expect(await read(page, "/trips/" + trip.id)).toMatchObject({
    name: "京都 🍡",
    description: "Tea, temples",
  });
  await page.reload();
  await button(page, "Sign out").click();
  await button(page, "Sign in as traveler B").click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("Tea, temples")).toHaveCount(0);
  await button(page, "Sign out").click();
  await button(page, "Sign in as traveler A").click();
  await expect(page.getByText("Tea, temples")).toBeVisible();
  await button(page, "Delete trip").click();
  await button(page, "Keep trip").click();
  await button(page, "Delete trip").click();
  await button(page, "Delete permanently").click();
  await expect(page.getByRole("heading", { name: "Keep this" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "京都 🍡" })).toHaveCount(0);
  expect(await read(page, "/trips")).toHaveLength(1);
});
test("accepts Japanese trip names within the form's character limit", async ({
  page,
}) => {
  const trip = await create(page);
  await login(page, "/trips/" + trip.id);
  await button(page, "Edit trip").click();
  const name = "京都".repeat(60);
  await page.getByLabel("Trip name").fill(name);
  await button(page, "Save trip").click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  expect((await read(page, "/trips/" + trip.id)).name).toBe(name);
});
test("slow dashboard, rejected session and offline retry preserve the trip", async ({
  page,
  context,
}) => {
  await create(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/trips?*", async (route) => {
    await gate;
    await route.fulfill({
      status: 401,
      json: { error: { message: "Please sign in again." } },
    });
  });
  await login(page);
  await expect(page.getByText(/Loading your trips/)).toBeVisible();
  release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Please sign in again.",
  );
  await page.unroute("**/api/v1/trips?*");
  await context.setOffline(true);
  await button(page, "Try again").click();
  await expect(page.getByRole("main").getByRole("alert")).not.toContainText(
    "Please sign in again.",
  );
  await context.setOffline(false);
  await button(page, "Try again").click();
  await expect(page.getByRole("heading", { name: tokyo.name })).toBeVisible();
});

test("the initial search debounce cannot reverse a rapid page change", async ({
  page,
}) => {
  // Freeze the first quarter second of the dashboard even on a slow CI runner.
  await page.clock.install({ time: new Date("2026-10-02T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-10-02T12:01:00Z"));
  const offsets: number[] = [];
  await page.route("**/api/v1/trips?*", (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset"),
    );
    offsets.push(offset);
    return route.fulfill({
      json: {
        data: Array.from({ length: offset ? 1 : 50 }, (_, i) => ({
          ...tokyo,
          id: String(i + offset),
          name: "Trip " + (i + offset + 1),
        })),
      },
    });
  });
  await login(page);
  const next = page.getByRole("button", { name: "Next", exact: true });
  const last = page.getByRole("heading", { name: "Trip 51", exact: true });
  await next.click();
  await expect(last).toBeVisible();
  await page.getByRole("button", { name: "Previous" }).click();
  await next.click();
  await expect(last).toBeVisible();
  await page.clock.runFor(300);
  await expect(last).toBeVisible({ timeout: 2000 });
  expect(offsets.slice(-3)).toEqual([50, 0, 50]);
});

test("overview links open the selected day, discovery and main navigation", async ({
  page,
}) => {
  const trip = await create(page);
  await login(page, "/trips/" + trip.id);
  await page
    .getByRole("link", { name: /02.*A day full of possibility/ })
    .click();
  const dayTwo = page.getByRole("button", { name: /Day 2 ·/ });
  await expect(dayTwo).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(dayTwo).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: /Find your next stop/ }).click();
  await expect(page).toHaveURL(/itinerary#discover$/);
  await expect(
    page.getByRole("searchbox", { name: /Search places/ }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Home" })
    .click();
  await page.getByRole("link", { name: /Start planning/ }).click();
  await page.getByRole("link", { name: /waypoint/i }).click();
  await expect(
    page.getByRole("heading", { name: /Less planning/ }),
  ).toBeVisible();
});
