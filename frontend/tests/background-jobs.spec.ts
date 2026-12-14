import { expect, test } from "@playwright/test";

test("legacy jobs links return to the trip overview", async ({
  page,
  request,
}) => {
  const created = await request.post("http://localhost:18080/api/v1/trips", {
    headers: { Authorization: "Bearer e2e-user-a" },
    data: {
      name: "Tokyo holiday",
      destination: "Tokyo",
      timezone: "Asia/Tokyo",
      start_date: "2026-12-01",
      end_date: "2026-12-02",
      description: "",
    },
  });
  expect(created.status()).toBe(201);
  const { data: trip } = await created.json();
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.goto(`/trips/${trip.id}/jobs`);
  await expect(page).toHaveURL(`/trips/${trip.id}`);
  await expect(page.getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Background planning")).toHaveCount(0);
});
