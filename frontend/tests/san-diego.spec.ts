import { openTrip } from "./fixtures/trip";
import { test, expect, fetchForPage } from "./fixtures/test";

import { mapsScript } from "./fixtures/maps";

test("schedule five San Diego venues directly from discovery", async ({
  page,
}) => {
  await page.route("https://maps.googleapis.com/maps/api/js?**", (r) =>
    r.fulfill({ contentType: "application/javascript", body: mapsScript }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: "San Diego day",
    destination: "San Diego",
    start_date: "2026-12-12",
    end_date: "2026-12-12",
    timezone: "America/Los_Angeles",
  });
  await page.getByRole("link", { name: "Trip planner" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Filters" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(
    page.getByRole("region", { name: "Place search results" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Minimum rating").selectOption("4");
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const names = [
    "Balboa Park",
    "San Diego Zoo",
    "La Jolla Cove",
    "USS Midway",
    "Old Town",
  ];
  // Exercise the photo UI with a deterministic image and provider attribution.
  await page.route("**/places/search?**", async (route) => {
    const response = await fetchForPage(route,page);
    const body = await response.json();
    if (body.data?.[0]?.name === "Balboa Park") {
      body.data[0].photo = {
        name: "places/park/photos/one",
        authors: [
          {
            name: "Test photographer",
            url: "https://example.org/photographer",
          },
        ],
      };
    }
    await route.fulfill({ response, json: body });
  });
  await page.route("**/trips/*/places", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await fetchForPage(route,page);
    const body = await response.json();
    for (const place of body.data ?? [])
      if (place.details?.name === "Balboa Park")
        place.details.photo = {
          name: "places/park/photos/one",
          authors: [
            {
              name: "Test photographer",
              url: "https://example.org/photographer",
            },
          ],
        };
    await route.fulfill({ response, json: body });
  });
  await page.route("**/places/photo?**", (route) =>
    route.fulfill({ json: { data: "https://example.org/test-photo.svg" } }),
  );
  await page.route("https://example.org/test-photo.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"></svg>',
    }),
  );
  for (const name of names) {
    await page.getByLabel("Search places").fill(name);
    if (name === "Balboa Park") {
      await page
        .locator(".place-card")
        .filter({ hasText: name })
        .scrollIntoViewIfNeeded();
      await expect(page.getByRole("img", { name })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Test photographer" }),
      ).toHaveAttribute("href", "https://example.org/photographer");
    }
    await page
      .locator(".place-card")
      .filter({ hasText: name })
      .getByRole("button", { name: "Save to trip" })
      .click();
    await page
      .locator(".place-card")
      .filter({ hasText: name })
      .getByRole("button", { name: "Add to itinerary", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("option:checked").last()).toHaveText(name);
    await dialog.getByRole("button", { name: "Add activity" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator(".activity-card").filter({ hasText: name }),
    ).toHaveCount(1);
    await expect(page.getByLabel("Search places")).toHaveValue(name);
  }
  const photographedStop = page
    .locator(".activity-card")
    .filter({ hasText: "Balboa Park" });
  await photographedStop.scrollIntoViewIfNeeded();
  await expect(
    photographedStop.getByRole("img", { name: "Balboa Park" }),
  ).toBeVisible();
  await expect(
    photographedStop.getByRole("link", { name: "Test photographer" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close results" }).click();
  await expect(
    page.getByRole("region", { name: "Place search results" }),
  ).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search places" }).click();
  await expect(
    page.getByRole("region", { name: "Place search results" }),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Search places" }).press("Escape");
  await expect(
    page.getByRole("region", { name: "Place search results" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toBeVisible();
  await expect(page.locator(".activity-card")).toHaveCount(5);
  await page
    .locator(".activity-card")
    .first()
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Notes", exact: true })
    .fill("Unsaved note");
  const warning = page.waitForEvent("dialog").then(async (dialog) => {
    expect(dialog.type()).toBe("beforeunload");
    await dialog.accept();
  });
  await Promise.all([warning, page.reload()]);
  for (const name of names)
    await expect(
      page.locator(".activity-card").filter({ hasText: name }),
    ).toHaveCount(1);
});
