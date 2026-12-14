import { test, expect } from "@playwright/test";
import { mapsScript } from "./fixtures/maps";
import { openTrip } from "./fixtures/trip";

test("chat previews a day before saving", async ({ page }) => {
  await page.route("https://maps.googleapis.com/maps/api/js?**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: mapsScript }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: `Chat trip ${Date.now()}`,
    destination: "Tokyo, Japan",
    start_date: "2027-01-05",
    end_date: "2027-01-06",
    timezone: "Asia/Tokyo",
    description: "Food and museums",
  });
  await page.getByRole("link", { name: "Trip planner" }).click();
  await expect(page.getByRole("region", { name: "Daily itinerary" })).toBeVisible();
  await page.route("**/days/*/assistant", (route) =>
    route.fulfill({ json: { data: {
      action: "plan", date: "2027-01-05", start: "09:00", end: "11:00",
      visits: [
        { name: "Museum", start: "09:00", minutes: 60 },
        { name: "Café", start: "10:30", minutes: 30 },
      ],
    } } }),
  );
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const chat = page.locator("#trip-assistant");
  await chat.getByRole("textbox").fill("Plan my morning");
  await chat.getByRole("textbox").press("Enter");
  await expect(chat.getByRole("listitem")).toContainText(["09:00Museum", "10:30Café"]);
  await expect(chat.getByText(/Jan 5, 2027 · 09:00/)).toBeVisible();
  await expect(chat.getByRole("button", { name: "Save day to itinerary" })).toBeEnabled();
});
