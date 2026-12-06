import { test, expect } from "@playwright/test";

import { mapsScript } from "./fixtures/maps";

test("schedule five San Diego venues directly from discovery", async ({
  page,
}) => {
  await page.route("https://maps.googleapis.com/maps/api/js?**", (r) =>
    r.fulfill({ contentType: "application/javascript", body: mapsScript }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("button", { name: "New trip" }).click();
  for (const [label, value] of [
    ["Trip name", "San Diego day"],
    ["Destination", "San Diego"],
    ["Start date", "2026-12-12"],
    ["End date", "2026-12-12"],
    ["Time zone", "America/Los_Angeles"],
  ]) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByRole("button", { name: "Create trip", exact: true }).click();
  await page.getByRole("link", { name: "Discover & save" }).click();
  const names = [
    "Balboa Park",
    "San Diego Zoo",
    "La Jolla Cove",
    "USS Midway",
    "Old Town",
  ];
  for (const name of names) {
    await page.getByLabel("Search places").fill(name);
    await page
      .locator(".place-card")
      .filter({ hasText: name })
      .getByRole("button", { name: "Save to trip" })
      .click();
    await page
      .locator(".saved-card")
      .filter({ hasText: name })
      .getByRole("button", { name: "Schedule", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("option:checked").last()).toHaveText(name);
    await dialog.getByRole("button", { name: "Add activity" }).click();
    await expect(dialog).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Itinerary", exact: true }).click();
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
