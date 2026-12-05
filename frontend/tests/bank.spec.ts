import { expect, test } from "@playwright/test";

test("review and assign a Sandbox charge to the trip budget", async ({
  page,
}) => {
  let assigned = false;
  await page.route("**/api/v1/trips/*/bank", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toMatchObject({
        action: "assign",
        charge: "dinner",
      });
      assigned = true;
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fulfill({
      json: {
        data: {
          enabled: true,
          connected: true,
          auto: false,
          last_sync: "2026-12-02T12:00:00Z",
          charges: [
            {
              id: "dinner",
              merchant: "Sandbox dinner",
              category: "FOOD_AND_DRINK",
              location: "Shibuya, Tokyo",
              channel: "in store",
              description: "DINNER TOKYO",
              date: "2026-12-02",
              cents: 4500,
              currency: "USD",
              assigned,
              pending: false,
            },
          ],
        },
      },
    });
  });
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Trip name").fill("Sandbox budget");
  await page.getByLabel("Destination", { exact: true }).fill("Tokyo");
  await page.getByLabel("Start date").fill("2026-12-01");
  await page.getByLabel("End date").fill("2026-12-05");
  await page.getByLabel("Time zone").fill("Asia/Tokyo");
  await page.getByRole("button", { name: "Create trip", exact: true }).click();
  await page.getByRole("link", { name: "Organizer" }).click();
  await page.getByLabel("Budget (USD)").fill("1500");
  await page.getByRole("button", { name: "Set budget" }).click();
  await expect(page.getByText(/Remaining \$1,500.00/)).toBeVisible();
  await page.getByRole("button", { name: "Add to trip", exact: true }).click();
  await expect(page.getByText(/Remaining \$1,455.00/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Bank expenses" })).toContainText(
    "Shibuya, Tokyo",
  );
  await page.reload();
  await expect(page.getByText(/Remaining \$1,455.00/)).toBeVisible();
});
