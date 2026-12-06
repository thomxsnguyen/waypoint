import { expect, test } from "@playwright/test";
test("organizer persists across reload, searches a second destination and exports the itinerary", async ({
  page,
}) => {
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Trip name").fill("Travel management");
  await page.getByLabel("Destination", { exact: true }).fill("Tokyo");
  await page.getByLabel("Start date").fill("2026-12-02");
  await page.getByLabel("End date").fill("2026-12-03");
  await page.getByLabel("Time zone").fill("Asia/Tokyo");
  await page.getByRole("button", { name: "Create trip", exact: true }).click();
  await page.getByRole("link", { name: "Organizer" }).click();
  await page.getByLabel("Budget (USD)").fill("100");
  await page.getByRole("button", { name: "Set budget" }).click();
  await page.getByLabel("Expense", { exact: true }).fill("Lunch");
  await page.getByLabel("Category").fill("Food");
  await page.getByLabel("Amount (USD)").fill("12.50");
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByText(/Remaining \$87.50/)).toBeVisible();
  await page.getByLabel("Reservation name").fill("Night flight");
  await page.getByLabel("Date", { exact: true }).fill("2026-12-02");
  await page.getByRole("button", { name: "Add reservation" }).click();
  await page.getByLabel("Packing item").fill("Passport");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByLabel("Passport").check();
  await page.getByLabel("Destination name").fill("Kyoto");
  await page.getByRole("button", { name: "Add destination" }).click();
  await expect(page.getByText("Kyoto", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Passport")).toBeChecked();
  await expect(page.getByText(/Night flight/)).toBeVisible();
  await expect(page.getByText(/Lunch · Food/)).toBeVisible();
  await page.getByRole("link", { name: "Trip planner" }).click();
  await page.getByLabel("Search destination").selectOption("Kyoto");
  const searched = page.waitForResponse(
    (r) => r.url().includes("destination=Kyoto") && r.status() === 200,
  );
  await page.getByLabel("Search places").fill("museum");
  await searched;
  await page
    .getByRole("article")
    .first()
    .getByRole("button", { name: "Save to trip" })
    .click();
  await expect(
    page.getByRole("button", { name: "✓ Saved", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add activity" }).click();
  await page
    .getByRole("combobox", { name: /^Saved place/ })
    .selectOption({ label: "Tokyo National Museum" });
  await page.getByLabel("Notes", { exact: true }).fill("Collect tickets");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add activity" })
    .click();
  await expect(page.locator(".activity-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Export itinerary" }).click();
  await expect(
    page.getByRole("button", { name: "Print or save PDF" }),
  ).toBeEnabled();
  await expect(page.getByText("Collect tickets")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("heading", { name: "Dec 2, 2026" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dec 3, 2026" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print or save PDF" }),
  ).toBeHidden();
});
