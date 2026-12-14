import { expect, test } from "./fixtures/test";
import { create, login, read } from "./fixtures/traveler";
import type { Day } from "../lib/types";

test("a bookmarked generator without a draft returns to planning", async ({
  page,
}) => {
  await login(page, "/trips/plan");
  const main = page.getByRole("main");
  await expect(main.getByRole("alert")).toContainText(
    "Start on the trip planner",
  );
  await main.getByRole("button", { name: "Try again" }).click();
  await main.getByRole("link", { name: "Return to planner" }).click();
  await expect(page.getByLabel("Message Waypoint")).toBeEditable();
  expect(await read(page, "/trips")).toHaveLength(0);
});
test("view a partially saved trip after generation fails", async ({ page }) => {
  const trip = await create(page);
  await login(page);
  await page.evaluate((tripId) => {
    sessionStorage.setItem(
      "waypoint.landing-plan.v1",
      JSON.stringify({ tripId, brief: { destination: "Tokyo" } }),
    );
  }, trip.id);
  let days = 0;
  await page.route("**/days/*/generate-plan", (r) =>
    ++days === 1
      ? r.continue()
      : r.fulfill({
          status: 503,
          json: { error: { message: "Planning interrupted." } },
        }),
  );
  await page.goto("/trips/plan");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Planning interrupted",
  );
  await page.getByRole("link", { name: "View your trip" }).click();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }).getByRole("listitem"),
  ).toHaveCount(2);
  const saved: Day[] = await read(page, "/trips/" + trip.id + "/days");
  expect(saved.map((day) => day.activities.length)).toEqual([2, 0, 0, 0, 0]);
});
test("dashboard chat returns keyboard focus when closing a saved trip or dismissing general help", async ({
  page,
}) => {
  const trip = await create(page);
  await login(page);
  const launcher = page.getByRole("button", { name: "Ask Waypoint" });
  await launcher.press("Enter");
  await page
    .getByRole("region", { name: "Waypoint help" })
    .getByRole("button", { name: trip.name })
    .click();
  const connected = page.getByRole("region", { name: "Trip assistant" });
  await expect(connected.getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(connected).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await launcher.press("Enter");
  const prompt = page.getByLabel("Message Waypoint");
  await expect(prompt).toBeFocused();
  await prompt.press("Escape");
  await expect(launcher).toBeFocused();
});
