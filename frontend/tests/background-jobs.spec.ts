import { expect, test } from "@playwright/test";

test("submit and revisit a background itinerary task", async ({
  page,
  request,
}) => {
  const created = await request.post("http://localhost:18080/api/v1/trips", {
    headers: { Authorization: "Bearer e2e-user-a" },
    data: {
      name: "Background planning",
      destination: "Tokyo",
      timezone: "Asia/Tokyo",
      start_date: "2026-12-01",
      end_date: "2026-12-02",
      description: "",
    },
  });
  expect(created.status()).toBe(201);
  const { data: trip } = await created.json();
  let submitted = false;
  await page.route(`**/api/v1/trips/${trip.id}/jobs`, async (route) => {
    if (route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      expect(payload.kind).toBe("generate");
      expect(payload.request_id).toMatch(/^[0-9a-f-]{36}$/);
      submitted = true;
      await route.fulfill({ status: 202, json: { data: { id: "test-job" } } });
    } else {
      await route.fulfill({
        json: {
          data: {
            enabled: true,
            jobs: submitted
              ? [
                  {
                    id: "test-job",
                    kind: "generate",
                    status: "completed",
                    detail: "Added 2 activities.",
                  },
                ]
              : [],
          },
        },
      });
    }
  });
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.goto(`/trips/${trip.id}/jobs`);
  await page.getByRole("button", { name: "Queue task" }).click();
  await expect(page.getByText(/Added 2 activities/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Added 2 activities/)).toBeVisible();
});
