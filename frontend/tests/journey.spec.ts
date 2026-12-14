import { openTrip, openSavedPlaces } from "./fixtures/trip";
import { test, expect } from "./fixtures/test";
import { mapsScript } from "./fixtures/maps";
test.beforeEach(async ({ page }) => {
  await page.route("https://maps.googleapis.com/maps/api/js?**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: mapsScript }),
  );
});
test("persistent multi-day itinerary, marker selection, ownership, and deletion", async ({
  page,
  request,
}) => {
  const tripName = `Tokyo autumn journey ${Date.now()}`;
  let mapRequests = 0;
  await page.route("https://maps.googleapis.com/maps/api/js?**", (route) => {
    mapRequests += 1;
    return route.fulfill({
      contentType: "application/javascript",
      body:
        mapRequests === 2
          ? "{" +
            mapsScript +
            "};setTimeout(() => window.gm_authFailure(), 250)"
          : mapsScript,
    });
  });
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: tripName,
    destination: "Tokyo, Japan",
    start_date: "2026-11-12",
    end_date: "2026-11-16",
    timezone: "Asia/Tokyo",
    description: "Food and museums",
  });
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  const tripURL = page.url();
  const overview = page.locator(".overview-hero");
  await expect(overview.getByRole("heading")).toHaveText("Tokyo, Japan");
  await expect(overview.locator(".overview-dates")).toContainText("5 days");
  await expect(overview.locator("time")).toHaveText([
    "Nov 12, 2026",
    "Nov 16, 2026",
  ]);
  await expect(overview).toContainText("All times in Japan Standard Time");
  await expect(page.getByText("Food and museums")).toBeVisible();
  await page.getByRole("link", { name: "Trip planner" }).click();
  const sections = page.getByRole("navigation", { name: "Trip sections" });
  const itineraryRegion = page.getByRole("region", { name: "Daily itinerary" });
  await expect(sections).toBeVisible();
  const width = await itineraryRegion.evaluate((node) => node.clientWidth);
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(sections).toBeHidden();
  await expect
    .poll(() => itineraryRegion.evaluate((node) => node.clientWidth))
    .toBeGreaterThan(width);
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect(sections).toBeVisible();
  await expect(page.getByRole("link", { name: "Simulation" })).toHaveCount(0);
  const yelp = page.getByRole("link", { name: "Search on Yelp" });
  await expect(yelp).toBeHidden();
  await page.getByLabel("Search places").fill("fish & chips");
  await expect(yelp).toHaveAttribute(
    "href",
    "https://www.yelp.com/search?find_desc=fish+%26+chips&find_loc=Tokyo%2C+Japan",
  );
  await page.getByLabel("Search places").fill("museum");
  await expect(
    page.getByRole("heading", { name: "Tokyo National Museum", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".place-card").filter({ hasText: "Tokyo National Museum" }),
  ).toContainText("4.6 ★ on Google Maps · 820 reviews");
  await expect(
    page.locator(".place-card").filter({ hasText: "Sensō-ji" }),
  ).not.toContainText("★");
  const museum = page
    .locator(".place-card")
    .filter({ hasText: "Tokyo National Museum" });
  await expect(museum.getByText("View on Google Maps")).toBeHidden();
  await museum.getByText("View more").click();
  await expect(
    page.getByRole("link", { name: "Find Tokyo National Museum on Yelp" }),
  ).toHaveAttribute(
    "href",
    "https://www.yelp.com/search?find_desc=Tokyo+National+Museum&find_loc=Ueno+Park%2C+Tokyo",
  );
  await museum.getByText("View less").click();
  await expect(museum.getByText("View on Google Maps")).toBeHidden();
  await page
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", {
        name: "Tokyo National Museum",
        exact: true,
      }),
    })
    .getByRole("button", { name: "Save to trip" })
    .click();
  await page
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", { name: "Sensō-ji", exact: true }),
    })
    .getByRole("button", { name: "Save to trip" })
    .click();
  await expect(
    page.getByRole("button", { name: "✓ Saved", exact: true }),
  ).toHaveCount(2);
  await openSavedPlaces(page);
  await expect(
    page.getByRole("heading", { name: "Tokyo National Museum", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toBeVisible();
  await expect(page.locator(".map-message[role=alert]")).toContainText(
    "Google Maps could not authenticate",
  );
  await page.getByRole("button", { name: /Day 2/ }).click();
  const add = async (place: string, time: string, duration: string) => {
    await page.getByRole("button", { name: "Add activity" }).click();
    await page.getByText("Link a saved place").click();
    await page
      .getByRole("combobox", { name: /^Saved place/ })
      .selectOption({ label: place });
    await page.getByLabel("Start time").fill(time);
    await page.getByLabel("Duration (minutes)").fill(duration);
    await page.getByLabel("Notes", { exact: true }).fill("Buy tickets onsite");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Add activity" })
      .click();
  };
  await add("Tokyo National Museum", "09:30", "90");
  await expect(page.locator(".activity-card")).toHaveCount(1);
  await add("Sensō-ji", "12:00", "60");
  await expect(page.locator(".activity-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Retry map" }).click();
  await expect(page.getByRole("button", { name: /^Map:/ })).toHaveCount(2);
  expect(mapRequests).toBe(3);
  await page.getByRole("button", { name: "Start destination" }).click();
  await expect(page.locator(".route-time")).toHaveText("12 min");
  await expect(page.locator('[data-arrow="forward"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Hide route" }).click();
  await expect(page.locator(".route-time, [data-arrow]")).toHaveCount(0);
  await page.evaluate(() => {
    google.maps.importLibrary = async () => {
      throw new Error("Routing unavailable");
    };
  });
  await page.getByRole("button", { name: "Start destination" }).click();
  await expect(page.locator(".route-time")).toContainText("≈");
  await expect(page.getByText(/Straight-line estimates/)).toBeVisible();
  await page.getByRole("button", { name: "Hide route" }).click();
  await page.getByRole("button", { name: "Move activity 2 up" }).click();
  await expect(page.locator(".activity-card").first()).toContainText(
    "Sensō-ji",
  );
  await page
    .getByRole("button", { name: "Tokyo National Museum", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Map: Tokyo National Museum, activity 2",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Map: Sensō-ji, activity 1" }).click();
  await expect(
    page.getByRole("button", { name: "Sensō-ji", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .locator(".activity-card")
    .first()
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await page.getByLabel("Start time").fill("23:30");
  await page.getByLabel("Duration (minutes)").fill("90");
  await page.getByRole("button", { name: "Save activity" }).click();
  await expect(
    page.getByText("This activity ends after midnight.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Day 3/ }).click();
  await add("Tokyo National Museum", "10:00", "45");
  await expect(page.locator(".activity-card")).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: /Day 2/ }).click();
  await expect(page.locator(".activity-card").first()).toContainText(
    "Sensō-ji",
  );
  await expect(page.locator(".activity-card").last()).toContainText("09:30");
  await page.getByRole("button", { name: "Edit trip", exact: true }).click();
  await page.getByLabel("End date").fill("2026-11-12");
  await page.getByRole("button", { name: "Save trip", exact: true }).click();
  await expect(page.locator(".error[role=alert]")).toContainText(
    "Remove activities",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await openSavedPlaces(page);
  await page
    .locator(".saved-card")
    .filter({ hasText: "Tokyo National Museum" })
    .getByRole("button", { name: "Schedule", exact: true })
    .click();
  const schedule = page.getByRole("dialog", { name: "Schedule a saved place" });
  await schedule.getByLabel("Itinerary day").selectOption({ index: 0 });
  await expect(
    schedule.getByRole("combobox", { name: /^Saved place/ }),
  ).not.toHaveValue("");
  await schedule.getByRole("button", { name: "Add activity" }).click();
  await expect(
    page.getByText("Activity added to your itinerary."),
  ).toBeVisible();
  const temple = page.locator(".saved-card").filter({ hasText: "Sensō-ji" });
  const remove = temple.getByRole("button", { name: "Remove" });
  await remove.click();
  const confirmation = page.getByRole("dialog", {
    name: "Remove saved place?",
  });
  await expect(confirmation).toContainText("Sensō-ji");
  await confirmation.getByRole("button", { name: "Keep place" }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(temple).toBeVisible();
  await remove.click();
  await confirmation.getByRole("button", { name: "Remove place" }).click();
  await expect(temple).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Sign in as traveler B" }).click();
  await expect(page.locator(".error[role=alert]")).toContainText(
    "Resource not found",
  );
  const id = tripURL.split("/").pop();
  const res = await request.get(`http://localhost:18080/api/v1/trips/${id}`, {
    headers: { Authorization: "Bearer e2e-user-b" },
  });
  expect(res.status()).toBe(404);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.goto(tripURL + "/itinerary");
  await page.getByRole("button", { name: /Day 2/ }).click();
  await expect(page.locator(".activity-card")).toHaveCount(1);
  await expect(page.locator(".activity-card")).toContainText(
    "Tokyo National Museum",
  );
  await page.screenshot({
    path: test.info().outputPath("itinerary-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: test.info().outputPath("itinerary-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Delete trip", exact: true }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.getByRole("heading", { name: "My trips" })).toBeVisible();
  await expect(page.getByRole("heading", { name: tripName })).toHaveCount(0);
});

test("New trip asks one question at a time", async ({ page }) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("link", { name: "New trip" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await page.route("**/api/v1/planner-chat", (route) =>
    route.fulfill({
      json: {
        data: {
          brief: { destination: "Kyoto" },
          question: "When are you leaving?",
          ready: false,
        },
      },
    }),
  );
  await page.getByLabel("Message Waypoint").fill("Kyoto");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("heading", { name: "When are you leaving?" }),
  ).toBeVisible();
  await expect(page.getByText("Kyoto", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Where would you like to go?")).toHaveCount(0);
});

test("activities can be added and renamed without saved places", async ({
  page,
}) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: "Flexible day",
    destination: "Kyoto",
    start_date: "2027-04-10",
    end_date: "2027-04-10",
    timezone: "Asia/Tokyo",
  });
  await page.getByRole("link", { name: "Trip planner" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Lunch with friends", ""]) {
    await page.getByRole("button", { name: "Add activity" }).click();
    await dialog.getByLabel("Name the activity").fill(name);
    await dialog.getByRole("button", { name: "Add activity" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: name || "Untitled activity" }),
    ).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText("Lunch with friends")).toBeVisible();
  const card = page
    .locator(".activity-card")
    .filter({ hasText: "Untitled activity" });
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Name the activity").fill("Check in");
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(page.getByText("Check in", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Place details are unavailable.", { exact: false }),
  ).toHaveCount(0);
});
