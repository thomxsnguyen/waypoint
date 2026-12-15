import type { Page } from "@playwright/test";
import { test, expect, fetchForPage } from "./fixtures/test";
import { openSavedPlaces, openTrip } from "./fixtures/trip";
import { base, headers, login, read } from "./fixtures/traveler";

const timeline = (page: Page) =>
  page.getByRole("region", { name: "Daily itinerary" });
const cards = (page: Page) => timeline(page).getByRole("listitem");
const map = (page: Page) =>
  page.getByRole("region", { name: "Selected day map" });
const assistantPath = "**/days/*/assistant";
const mapsPath = "https://maps.googleapis.com/maps/api/js?**";
const edit = { action: "edit", stop: 1, start: "11:30", minutes: 45 };

// Includes Playwright actionability and assertion polling, through visible feedback.
async function measure(page: Page, name: string, action: () => Promise<void>) {
  const start = await page.evaluate(() => performance.now());
  await action();
  const elapsedMs = await page.evaluate(
    (start) => performance.now() - start,
    start,
  );
  await test.info().attach(name, {
    body: JSON.stringify({ elapsedMs }),
    contentType: "application/json",
  });
}

function holdRequest() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

async function planner(page: Page) {
  await login(page);
  await openTrip(page, {
    name: "Tokyo in January",
    destination: "Tokyo, Japan",
    start_date: "2027-01-05",
    end_date: "2027-01-07",
    timezone: "Asia/Tokyo",
  });
  await page.getByRole("link", { name: "Trip planner" }).click();
  await expect(
    timeline(page).getByText("A fresh day, all yours."),
  ).toBeVisible();
}

async function add(page: Page, name: string, start?: string, notes?: string) {
  await timeline(page).getByRole("button", { name: "Add activity" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to your day" });
  await dialog.getByLabel("Name the activity").fill(name);
  if (start) await dialog.getByLabel("Start time").fill(start);
  if (notes) await dialog.getByLabel("Notes").fill(notes);
  await dialog.getByRole("button", { name: "Add activity" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    cards(page).filter({ hasText: name || "Untitled activity" }),
  ).toBeVisible();
}

async function openChat(page: Page) {
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const chat = page.getByRole("region", { name: "Trip assistant" });
  await expect(chat.getByRole("textbox")).toBeFocused();
  return chat;
}

async function ask(page: Page, message: string) {
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  await input.fill(message);
  await input.press("Enter");
}

async function secondTab(page: Page) {
  const other = await page.context().newPage();
  await login(other, page.url());
  await expect(cards(other)).toHaveCount(1);
  return other;
}

test("assistant rejects a timing preview after a stop moves to another day in a second tab", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Tea ceremony", "09:00", "Keep the original time");
  await page.route(assistantPath, (route) =>
    route.fulfill({ json: { data: edit } }),
  );
  const chat = await openChat(page);
  await ask(page, "move tea to 11:30 for 45 mins");
  await expect(chat.getByRole("log")).toContainText("09:00 → 11:30");

  const other = await secondTab(page);
  await cards(other).getByRole("button", { name: "Edit", exact: true }).click();
  await other
    .getByLabel("Itinerary day", { exact: true })
    .selectOption({ index: 1 });
  await other.getByRole("button", { name: "Save activity" }).click();
  await expect(
    timeline(other).getByText("A fresh day, all yours."),
  ).toBeVisible();
  await other.close();

  const patch = page.waitForResponse(
    (r) =>
      r.url().includes("/api/v1/activities/") &&
      r.request().method() === "PATCH",
  );
  await chat.getByRole("button", { name: "Apply change" }).click();
  expect.soft((await patch).status()).toBe(409);
  await expect.soft(chat.getByRole("log")).toContainText("This stop changed.");
  await expect(chat.getByRole("button", { name: "Apply change" })).toBeHidden();
  await expect(
    timeline(page).getByText("A fresh day, all yours."),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Day 2/ }).click();
  await expect(cards(page)).toContainText("Tea ceremony");
  await expect(cards(page)).toContainText("09:00");
  await expect(cards(page)).toContainText("1 hr");
  await expect(cards(page)).toContainText("Keep the original time");
});

test("assistant shows a real schedule with a maximum-length activity name", async ({
  page,
}) => {
  await planner(page);
  const name = "東京".repeat(100);
  await add(page, name, "10:00");
  await page.reload();
  const chat = await openChat(page);
  await chat.getByRole("button", { name: "Show my schedule" }).click();
  await expect(chat.getByRole("log")).toContainText(
    `1. ${name} · 10:00 · 60 min`,
  );
});

test("assistant recovers an offline draft, confirms once, undoes and redoes a real timing change", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Breakfast");
  const chat = await openChat(page);
  const log = chat.getByRole("log");
  await chat.getByRole("button", { name: "Show my schedule" }).click();
  await expect(log).toContainText("1. Breakfast · Flexible start · 60 min");
  await chat.getByRole("textbox").press("Escape");
  await expect(chat).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Ask Waypoint" }),
  ).toBeFocused();
  await openChat(page);
  await ask(page, "yes");
  await expect(log).toContainText("no proposed change");
  const message = "i wanna sleep in. make breakfast 11:30 for 45 minutes";
  await ask(page, message);
  await expect(log).toContainText("The trip assistant is offline.");
  await expect(chat.getByRole("textbox")).toHaveValue(message);

  const gate = holdRequest();
  await page.route(assistantPath, async (route) => {
    await gate.wait;
    await route.fulfill({ json: { data: edit } });
  });
  const retry = page.waitForRequest(assistantPath);
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  const body = (await retry).postDataJSON();
  expect(body.history).toContain(
    "Waypoint: 1. Breakfast · Flexible start · 60 min",
  );
  expect(body.message).toBe(message);
  await expect(chat.getByRole("status")).toContainText("Waypoint is working");
  await expect(
    chat.getByRole("button", { name: "Send", exact: true }),
  ).toBeDisabled();
  gate.release();
  await expect(log).toContainText("unscheduled → 11:30");
  await expect(log).toContainText("60 → 45 min");
  await expect(cards(page)).toContainText("Any time");
  await ask(page, "yes please!");
  await expect(log).toContainText("Saved to your itinerary.");
  await expect(cards(page)).toContainText("11:30");
  await expect(cards(page)).toContainText("45 min");
  await chat.getByRole("button", { name: "Undo timing edit" }).click();
  await expect(log).toContainText("Previous timing restored.");
  await expect(cards(page)).toContainText("Any time");
  await expect(cards(page)).toContainText("1 hr");
  await chat.getByRole("button", { name: "Redo timing edit" }).click();
  await expect(log).toContainText("Edit restored.");
  await expect(cards(page)).toContainText("11:30");
  await chat.getByRole("button", { name: "Close assistant" }).click();
  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("11:30");
  await expect(cards(page)).toContainText("45 min");
});

test("concurrency protects a manual edit in another tab and leaves the rejected draft available", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Dinner", "18:00");
  const other = await secondTab(page);
  for (const tab of [page, other]) {
    await cards(tab).getByRole("button", { name: "Edit", exact: true }).click();
  }
  await page.getByLabel("Notes", { exact: true }).fill("New address");
  await other.getByLabel("Name the activity").fill("Late dinner");
  await page.getByRole("button", { name: "Save activity" }).click();
  await expect(cards(page)).toContainText("New address");
  const dialog = other.getByRole("dialog", { name: "Edit activity" });
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(dialog.getByRole("alert")).toContainText("This stop changed.");
  await expect(dialog.getByLabel("Name the activity")).toHaveValue(
    "Late dinner",
  );
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await other.reload();
  await expect(cards(other)).toContainText("New address");
  await expect(cards(other)).not.toContainText("Late dinner");
  await other.close();
});

test("activity dialog cancels, validates, handles a double click, and saves an overnight change on another day", async ({
  page,
}) => {
  await planner(page);
  const schedule = timeline(page);
  await schedule.getByRole("link", { name: "Discover places" }).click();
  await expect(page).toHaveURL(/#discover$/);
  const create = schedule.getByRole("button", { name: "Add activity" });
  const dialog = page.getByRole("dialog");
  await create.click();
  await dialog.getByLabel("Name the activity").fill("Canceled");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(cards(page)).toHaveCount(0);

  await create.click();
  const minutes = dialog.getByLabel("Duration (minutes)");
  const submit = dialog.getByRole("button", { name: "Add activity" });
  let posts = 0;
  const gate = holdRequest();
  await page.route("**/days/*/activities", async (route) => {
    posts++;
    await gate.wait;
    await route.continue();
  });
  for (const invalid of ["0", "-50", "1441"]) {
    await minutes.fill(invalid);
    await submit.click();
    expect(
      await minutes.evaluate(
        (element: HTMLInputElement) => element.validity.valid,
      ),
    ).toBe(false);
    await expect(dialog).toBeVisible();
  }
  expect(posts).toBe(0);
  for (const boundary of ["1", "1440"]) {
    await minutes.fill(boundary);
    expect(
      await minutes.evaluate((input: HTMLInputElement) => input.validity.valid),
    ).toBe(true);
  }
  await minutes.fill("");
  await submit.dblclick();
  await expect(dialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
  gate.release();
  await expect(dialog).toBeHidden();
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("Untitled activity");
  await expect(cards(page)).toContainText("Any time");
  await expect(cards(page)).toContainText("1 hr");
  expect(posts).toBe(1);

  await cards(page).getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name the activity").fill("夜の散歩 🌙");
  await dialog.getByLabel("Start time").fill("23:45");
  await minutes.fill("30");
  await dialog.getByLabel("Notes").fill("Meet at the east gate");
  await dialog.getByLabel("Itinerary day").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(schedule.getByText("Changes saved.")).toBeVisible();
  await expect(schedule.getByText("A fresh day, all yours.")).toBeVisible();
  await page.getByRole("button", { name: /Day 2/ }).click();
  await expect(cards(page)).toContainText("ends after midnight");
  await page.reload();
  await expect(page.getByRole("button", { name: /Day 2/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(cards(page)).toHaveCount(1);
  for (const text of [
    "夜の散歩 🌙",
    "23:45",
    "30 min",
    "Meet at the east gate",
    "ends after midnight",
  ])
    await expect(cards(page)).toContainText(text);
  await page.getByRole("button", { name: /Day 3/ }).click();
  await expect(schedule.getByText("A fresh day, all yours.")).toBeVisible();
});

test("activity order survives drag, arrow controls, removal and reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await planner(page);
  await add(page, "Coffee");
  await add(page, "Shopping");
  await add(page, "Dinner");
  const items = cards(page);
  await expect(
    items.getByRole("button", { name: "Move activity 1 up" }),
  ).toBeDisabled();
  await expect(
    items.getByRole("button", { name: "Move activity 3 down" }),
  ).toBeDisabled();
  await timeline(page).getByRole("list").scrollIntoViewIfNeeded();
  await measure(page, "itinerary-drag", async () => {
    await items
      .filter({ hasText: "Coffee" })
      .dragTo(items.filter({ hasText: "Dinner" }), {
        sourcePosition: { x: 10, y: 10 },
        targetPosition: { x: 10, y: 10 },
      });
    await expect(items).toContainText(["Shopping", "Dinner", "Coffee"]);
  });
  await page.reload();
  await expect(items).toContainText(["Shopping", "Dinner", "Coffee"]);
  await items.getByRole("button", { name: "Move activity 1 down" }).click();
  await expect(items).toContainText(["Dinner", "Shopping", "Coffee"]);
  await items.getByRole("button", { name: "Move activity 3 up" }).click();
  await expect(items).toContainText(["Dinner", "Coffee", "Shopping"]);
  await items
    .filter({ hasText: "Coffee" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(items).toHaveCount(2);
  await page.reload();
  await expect(items).toHaveCount(2);
  await expect(items).toContainText(["Dinner", "Shopping"]);
});

test("export retries an unavailable itinerary and passes local times, notes and empty days to print", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Lunch 🍱", "12:00", "Bring cash");
  const offline = holdRequest();
  await page.route("**/trips/*/days", async (route) => {
    await offline.wait;
    await route.fulfill({
      status: 503,
      json: { error: { message: "Itinerary temporarily unavailable" } },
    });
  });
  await timeline(page).getByRole("link", { name: "Export itinerary" }).click();
  await expect(
    page.getByRole("heading", { name: "Itinerary export" }),
  ).toBeVisible();
  const print = page.getByRole("button", { name: "Print or save PDF" });
  await expect(
    page.getByText("Preparing your printable itinerary…"),
  ).toBeVisible();
  await expect(print).toBeDisabled();
  offline.release();
  await expect(
    page.getByText("Itinerary temporarily unavailable"),
  ).toBeVisible();
  await expect(print).toBeDisabled();
  await page.unroute("**/trips/*/days");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("All times in Asia/Tokyo")).toBeVisible();
  const lunch = page.getByRole("listitem").filter({ hasText: "Lunch 🍱" });
  await expect(lunch).toContainText("12:00 · 60 minutes");
  await expect(lunch).toContainText("Bring cash");
  await expect(page.getByText("No activities planned.")).toHaveCount(2);
  await page.evaluate(() => {
    window.print = () => {
      performance.mark("print-dialog");
    };
  });
  await print.click();
  expect(
    await page.evaluate(
      () => performance.getEntriesByName("print-dialog").length,
    ),
  ).toBe(1);
});

test("discovery chooses a trip from Explore or Saved places and redirects old links", async ({
  page,
}) => {
  await login(page);
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("link", { name: "Explore" }).click();
  const plan = page.getByRole("link", { name: "Start planning" });
  await expect(plan).toHaveAttribute("href", "/plan");
  await page
    .getByRole("main")
    .getByRole("link", { name: /My trips/ })
    .click();
  await expect(page.getByRole("heading", { name: "My trips" })).toBeVisible();
  await openTrip(page, {
    name: "Waiting for spring",
    destination: "Kyoto",
    start_date: "2027-04-01",
    end_date: "2027-04-02",
    timezone: "Asia/Tokyo",
  });
  const trip = page.url();
  await nav.getByRole("link", { name: "Explore" }).click();
  await page.getByRole("link", { name: /Waiting for spring/ }).click();
  await expect(page).toHaveURL(trip + "/itinerary?places=search#discover");
  await expect(
    page.getByRole("searchbox", { name: "Search places" }),
  ).toBeVisible();

  await nav.getByRole("link", { name: "Saved places" }).click();
  await page.getByRole("link", { name: /Waiting for spring/ }).click();
  await expect(page).toHaveURL(trip + "/itinerary?places=saved#discover");
  const saved = page.getByRole("complementary", { name: "Saved places" });
  await expect(saved).toContainText("Your collection is waiting");
  await saved.getByRole("button", { name: "Close saved places" }).click();
  await expect(saved).toBeHidden();

  // Legacy links must redirect before a streamed page starts rendering.
  const redirect = await page.request.get(trip + "/places", { maxRedirects: 0 });
  expect(redirect.status()).toBe(307);
  expect(new URL(redirect.headers().location, trip).href).toBe(
    trip + "/itinerary#discover",
  );
  await page.goto(trip + "/places");
  await expect(page).toHaveURL(trip + "/itinerary#discover");
  await expect(
    page.getByRole("heading", { name: "Explore places" }),
  ).toBeVisible();
});

test("discovery retries a failed chooser and pages through 51 synthetic trips", async ({
  page,
}) => {
  await login(page);
  const trips = Array.from({ length: 51 }, (_, i) => ({
    id: `trip-${i}`,
    name: `Weekend ${i + 1}`,
    destination: "Kyoto",
  }));
  let fail = true;
  const offline = holdRequest();
  await page.route("**/api/v1/trips?offset=*", async (route) => {
    if (fail) {
      await offline.wait;
      await route.fulfill({
        status: 503,
        json: { error: { message: "Please reconnect" } },
      });
      return;
    }
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset"),
    );
    await route.fulfill({ json: { data: trips.slice(offset, offset + 50) } });
  });
  await page.goto("/trips/explore");
  await expect(page.getByText("Loading trips…")).toBeVisible();
  offline.release();
  await expect(page.getByText("Please reconnect")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  const weekends = page.getByRole("link", { name: /Weekend / });
  await expect(weekends).toHaveCount(50);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(weekends).toHaveCount(1);
  await expect(weekends).toContainText("Weekend 51");
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(weekends).toHaveCount(50);
});

test("discovery switches destinations, cancels a slow query and filters the latest results", async ({
  page,
}) => {
  await planner(page);
  // Additional destinations are stored by the API, but the Organizer has no destination editor.
  const id = new URL(page.url()).pathname.split("/")[2];
  const path = `/trips/${id}/organizer`;
  const data = await read(page, path);
  const put = await page.request.put(base + path, {
    headers,
    data: { ...data, destinations: ["San Diego"] },
  });
  expect(put.status()).toBe(200);
  await page.reload();
  const input = page.getByRole("searchbox", { name: "Search places" });
  const results = page.getByRole("region", { name: "Place search results" });
  const filters = page.getByRole("button", { name: /^Filters/ });
  const minimum = page.getByLabel("Minimum rating");
  const reviews = page.getByLabel("Review count");
  const clear = page.getByRole("button", { name: "Clear filters" });
  await input.fill("P");
  await expect(results).toBeHidden();
  await page.getByLabel("Search destination").selectOption("San Diego");
  await expect(input).toHaveAttribute(
    "placeholder",
    "Search places in San Diego",
  );
  const gate = holdRequest();
  await page.route("**/places/search?**q=Zoo", async (route) => {
    const old = await fetchForPage(route, page);
    await gate.wait;
    await route.fulfill({ response: old });
  });
  await input.fill("Zoo");
  await expect(results.getByRole("status")).toContainText("Finding places");
  await measure(page, "itinerary-search", async () => {
    await input.fill("Park");
    await expect(
      results.getByRole("heading", { name: "Balboa Park" }),
    ).toBeVisible();
  });
  gate.release();
  await filters.click();
  await expect(clear).toBeDisabled();
  await minimum.selectOption("4.5");
  await reviews.selectOption("500");
  await expect(filters).toHaveText("Filters (2)");
  await expect(results).toContainText("No places match your filters");
  await reviews.press("Escape");
  await expect(filters).toBeFocused();
  await expect(minimum).toBeHidden();
  await filters.click();
  await clear.click();
  await expect(clear).toBeDisabled();
  await input.click();
  await expect(minimum).toBeHidden();
  await expect(results.getByRole("article")).toHaveCount(1);
  await expect(results.getByRole("article")).toContainText("Balboa Park");
  await expect(
    results.getByRole("link", { name: "Search on Yelp" }),
  ).toHaveAttribute("href", /find_desc=Park&find_loc=San\+Diego/);
  await input.press("Escape");
  await expect(results).toBeHidden();
  await input.click();
  await expect(results).toContainText("Balboa Park");
  await results.getByRole("button", { name: "Close results" }).click();
  await expect(results).toBeHidden();
});

test("discovery keeps attribution, links and notes usable when a photo fails", async ({
  page,
}) => {
  await planner(page);
  await page.route("**/places/search?**", async (route) => {
    const response = await fetchForPage(route, page);
    const body = await response.json();
    body.data[0].photo = { name: "places/museum/photos/expired", authors: [] };
    await route.fulfill({ response, json: body });
  });
  await page.route("**/places/photo?**", (route) =>
    route.fulfill({ json: { data: "https://example.org/expired.png" } }),
  );
  await page.route("https://example.org/expired.png", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  const image = page.waitForResponse("https://example.org/expired.png");
  await page.getByRole("searchbox").fill("museums");
  const result = page
    .getByRole("article")
    .filter({ hasText: "Tokyo National Museum" });
  await result.scrollIntoViewIfNeeded();
  expect((await image).status()).toBe(404);
  await expect(result.getByText("⌖")).toBeVisible();
  await expect(result).toContainText("4.6 ★ on Google Maps · 820 reviews");
  await result.getByText("View more").click();
  await expect(result.getByText("Ueno Park, Tokyo")).toBeVisible();
  await expect(
    result.getByRole("link", { name: /View on Google Maps/ }),
  ).toHaveAttribute("href", "https://maps.google.com/");
  await expect(
    result.getByRole("link", { name: /Find Tokyo National Museum on Yelp/ }),
  ).toHaveAttribute("href", /find_loc=Ueno\+Park%2C\+Tokyo/);
  await result.getByText("View less").click();
  await expect(result.getByText("Ueno Park, Tokyo")).toBeHidden();
  await result.getByRole("button", { name: "Save to trip" }).click();
  await expect(result.getByRole("button", { name: "✓ Saved" })).toBeDisabled();
  await openSavedPlaces(page);
  const saved = page.getByRole("complementary", { name: "Saved places" });
  await saved.getByRole("button", { name: "Edit notes" }).click();
  const dialog = page.getByRole("dialog", { name: "Place notes" });
  await dialog.getByLabel("Notes").fill("東門 — meet at 09:00");
  await dialog.getByRole("button", { name: "Save notes" }).click();
  await expect(saved).toContainText("東門 — meet at 09:00");
  await page.reload();
  await expect(saved).toContainText("東門 — meet at 09:00");
});

test("map retries a script outage and skips stops without coordinates when showing an incomplete route", async ({
  page,
}) => {
  await page.route(mapsPath, (route) => route.abort());
  await planner(page);
  const panel = map(page);
  await expect(panel.getByRole("alert")).toContainText(
    "The map could not load",
  );
  await add(page, "Hotel lobby");
  await page.unroute(mapsPath);
  await panel.getByRole("button", { name: "Retry map" }).click();
  await expect(panel).toContainText("No mapped activities yet");
  await timeline(page).getByRole("button", { name: "Hide map" }).click();
  await expect(panel).toBeHidden();
  await timeline(page).getByRole("button", { name: "Show map" }).click();
  await expect(panel).toContainText("No mapped activities yet");
  await page.evaluate(() => {
    const load = google.maps.importLibrary;
    const fit = google.maps.Map.prototype.fitBounds;
    google.maps.Map.prototype.fitBounds = function (bounds, padding) {
      performance.mark("map-fit");
      fit.call(this, bounds, padding);
    };
    google.maps.importLibrary = (async (library: string) => {
      if (library !== "routes") return load(library);
      performance.mark("routes-request");
      return load(library);
    }) as typeof load;
  });

  await page.getByRole("searchbox").fill("Tokyo");
  const route = panel.getByRole("button", { name: "Start destination" });
  const results = page.getByRole("region", { name: "Place search results" });
  for (const name of ["Tokyo National Museum", "Sensō-ji"]) {
    const result = results.getByRole("article").filter({ hasText: name });
    await result.getByRole("button", { name: "Save to trip" }).click();
    await result.getByRole("button", { name: "Add to itinerary" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Add activity" })
      .click();
    await expect(cards(page).filter({ hasText: name })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Map: " + name }),
    ).toBeVisible();
    if (name === "Tokyo National Museum") await expect(route).toBeHidden();
  }
  await results.getByRole("button", { name: "Close results" }).click();
  await expect(panel).toContainText("2 stops");
  await expect(cards(page)).toHaveCount(3);
  expect(
    await page.evaluate(() => performance.getEntriesByName("map-fit").length),
  ).toBeGreaterThan(0);
  await timeline(page).getByRole("button", { name: "Hide map" }).click();
  await measure(page, "itinerary-map", async () => {
    await timeline(page).getByRole("button", { name: "Show map" }).click();
    await expect(panel.getByRole("button", { name: /^Map:/ })).toHaveCount(2);
  });
  expect(
    await page.evaluate(
      () => performance.getEntriesByName("routes-request").length,
    ),
  ).toBe(0);
  await measure(page, "itinerary-route", async () => {
    await route.click();
    await expect(panel.getByText("12 min", { exact: true })).toBeVisible();
  });
  expect(
    await page.evaluate(
      () => performance.getEntriesByName("routes-request").length,
    ),
  ).toBe(1);
  await panel.getByRole("button", { name: "Hide route" }).click();
  await page.evaluate(() => {
    const load = google.maps.importLibrary;
    google.maps.importLibrary = (async (library: string) =>
      library === "routes"
        ? { Route: { computeRoutes: async () => ({ routes: [{ legs: [] }] }) } }
        : load(library)) as typeof load;
  });
  await route.click();
  await expect(panel).toContainText("Straight-line estimates");
  await expect(panel.getByText(/^≈ \d+ min$/)).toBeVisible();
  const temple = panel.getByRole("button", {
    name: "Map: Sensō-ji, activity 3",
  });
  await temple.click();
  await expect(
    cards(page).getByRole("button", { name: "Sensō-ji", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await cards(page)
    .filter({ hasText: "Tokyo National Museum" })
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(
    panel.getByRole("button", { name: "Map: Sensō-ji, activity 2" }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Hide route" })).toBeHidden();
  await expect(panel.getByText(/Straight-line estimates/)).toBeHidden();
  await openSavedPlaces(page);
  await expect(
    page
      .getByRole("complementary", { name: "Saved places" })
      .getByRole("article"),
  ).toHaveCount(2);
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page)).toContainText(["Hotel lobby", "Sensō-ji"]);
});

// Only the assistant response is synthetic. Exercise the API's visits/remove
// contract and inspect the real saved schedule after a browser reload.
async function mockPreview(page: Page, mode: "replace" | "add") {
  const id = new URL(page.url()).pathname.split("/")[2];
  const [day] = await read(page, `/trips/${id}/days`);
  const addition = mode === "add";
  const visit = addition
    ? {
        provider_place_id: "sensoji",
        name: "Sensō-ji",
        start: "13:30",
        minutes: 45,
      }
    : {
        provider_place_id: "tokyo-museum",
        name: "Tokyo National Museum",
        start: "10:00",
        minutes: 90,
      };
  await page.route(
    assistantPath,
    (route) =>
      route.fulfill({
        json: {
          data: {
            action: "plan",
            day_id: day.id,
            date: day.date,
            start: visit.start,
            end: addition ? "14:15" : "11:30",
            visits: [visit],
            addition,
            remove: addition ? [] : [day.activities[0]],
          },
        },
      }),
    { times: 1 },
  );
}

test("assistant replaces one visit only after confirmation, then adds a second stop without losing a scheduled dinner", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Shopping", "10:00");
  await add(page, "Dinner", "18:00", "Reservation at six");
  await mockPreview(page, "replace");
  const chat = await openChat(page);
  await ask(page, "replace shopping with a museum");
  const log = chat.getByRole("log");
  await expect(log).toContainText("This would replace Shopping.");
  await expect(log).toContainText("Jan 5, 2027 · 10:00–11:30");
  await expect(log).toContainText("Visit times are estimates.");
  await expect(log.getByRole("listitem")).toContainText(
    "Tokyo National Museum",
  );
  await expect(cards(page)).toContainText(["Shopping", "Dinner"]);
  await chat.getByRole("button", { name: "Save day to itinerary" }).click();
  await expect(log).toContainText("I saved 1 stop");
  await expect(cards(page)).toContainText(["Tokyo National Museum", "Dinner"]);
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page)).toContainText([
    "Tokyo National Museum",
    "Reservation at six",
  ]);
  await expect(cards(page).first()).toContainText("1 hr 30 min");
  await mockPreview(page, "add");
  await openChat(page);
  await ask(page, "add a temple after that");
  await expect(log).toContainText("Suggested stop");
  await expect(cards(page)).toHaveCount(2);
  await chat.getByRole("button", { name: "Add to itinerary" }).click();
  await expect(cards(page)).toContainText([
    "Tokyo National Museum",
    "Sensō-ji",
    "Dinner",
  ]);
  await page.reload();
  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page)).toContainText(["10:00", "13:30", "18:00"]);
  await expect(cards(page)).toContainText([
    "Tokyo National Museum",
    "Sensō-ji",
    "Reservation at six",
  ]);
});

test("assistant rejects a stale replacement without deleting an updated visit or creating the proposed place", async ({
  page,
}) => {
  await planner(page);
  await add(page, "Shopping", "10:00");
  await mockPreview(page, "replace");
  const chat = await openChat(page);
  await ask(page, "swap the first visit for a museum");
  await expect(chat.getByRole("log")).toContainText(
    "This would replace Shopping.",
  );
  const other = await secondTab(page);
  await cards(other).getByRole("button", { name: "Edit", exact: true }).click();
  await other.getByLabel("Name the activity").fill("Meet family");
  await other.getByRole("button", { name: "Save activity" }).click();
  await expect(cards(other)).toContainText("Meet family");
  await other.close();

  await ask(page, "confirm");
  await expect(chat.getByRole("log")).toContainText("Ask for a fresh preview");
  await expect(
    chat.getByRole("button", { name: "Save day to itinerary" }),
  ).toBeHidden();
  await expect(cards(page)).toContainText("Meet family");
  await openSavedPlaces(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("Meet family");
  await expect(
    page.getByRole("complementary", { name: "Saved places" }),
  ).toContainText("Your collection is waiting");
});

test("activity save in flight cannot close a newer draft after the first dialog is dismissed", async ({
  page,
}) => {
  await planner(page);
  const gate = holdRequest();
  await page.route("**/days/*/activities", async (route) => {
    await gate.wait;
    await route.continue();
  });
  const create = timeline(page).getByRole("button", { name: "Add activity" });
  const dialog = page.getByRole("dialog", { name: "Add to your day" });
  const title = dialog.getByLabel("Name the activity");
  const save = dialog.getByRole("button", { name: "Add activity" });
  await create.click();
  await title.fill("Check out");
  await save.click();
  await expect(dialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await create.click();
  await title.fill("Catch the train");
  const updated = page.waitForResponse("**/trips/*/days");
  gate.release();
  expect((await updated).status()).toBe(200);
  await expect(dialog).toBeVisible();
  await expect(title).toHaveValue("Catch the train");
  await save.click();
  await expect(cards(page)).toHaveCount(2);
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page)).toContainText(["Check out", "Catch the train"]);
});

test("discovery keeps the schedule usable while the map loads and makes slow place saves visible", async ({
  page,
}) => {
  await planner(page);
  const fetchData = holdRequest();
  const maps = holdRequest();
  const saving = holdRequest();
  await page.route("**/trips/*/days", async (route) => {
    await fetchData.wait;
    await route.continue();
  });
  await page.route("**/trips/*/places", async (route) => {
    if (route.request().method() === "POST") await saving.wait;
    else await fetchData.wait;
    await route.continue();
  });
  await page.route(mapsPath, async (route) => {
    await maps.wait;
    await route.fallback();
  });
  await openSavedPlaces(page);
  const saved = page.getByRole("complementary", { name: "Saved places" });
  await expect(saved.getByRole("status")).toContainText("Loading saved places");
  await expect(timeline(page)).toContainText("Loading itinerary");
  fetchData.release();
  await expect(saved).toContainText("Your collection is waiting");
  await expect(map(page)).toContainText("Loading map");
  await add(page, "Meet friends");
  await expect(map(page)).toContainText("Loading map");
  maps.release();
  await expect(map(page)).toContainText("No mapped activities");
  await page.getByRole("searchbox").fill("temple");
  const result = page.getByRole("article").filter({ hasText: "Sensō-ji" });
  await result.getByRole("button", { name: "Save to trip" }).click();
  await expect(result.getByRole("button", { name: "Saving…" })).toBeDisabled();
  saving.release();
  await expect(result.getByRole("button", { name: "✓ Saved" })).toBeDisabled();
  await page.reload();
  await expect(saved.getByRole("article")).toContainText("Sensō-ji");
  await expect(cards(page)).toContainText("Meet friends");
});

test("assistant gives a read-only café suggestion and discards an unconfirmed preview on a new question", async ({
  page,
}) => {
  await planner(page);
  const chat = await openChat(page);
  const log = chat.getByRole("log");
  const recommendation =
    "Try the garden café in Ueno. Check opening hours before heading out.";
  await page.route(
    assistantPath,
    (route) =>
      route.fulfill({
        json: { data: { action: "reply", reply: recommendation } },
      }),
    { times: 1 },
  );
  await chat.getByRole("button", { name: "Find a café nearby" }).click();
  await expect(log).toContainText(recommendation);
  await mockPreview(page, "add");
  await ask(page, "actually add a temple");
  await expect(log).toContainText("Suggested stop");
  const confirm = chat.getByRole("button", { name: "Add to itinerary" });
  await expect(confirm).toBeEnabled();
  await ask(page, "Show my schedule");
  await expect(log).toContainText(
    "There are no stops scheduled for this day yet.",
  );
  await expect(confirm).toBeHidden();
  await ask(page, "yes");
  await expect(log).toContainText("no proposed change");
  await page.reload();
  await expect(timeline(page)).toContainText("A fresh day, all yours.");
});
