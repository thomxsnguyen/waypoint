import { expect, type Page } from "@playwright/test";

export async function openTrip(
  page: Page,
  data: {
    name: string;
    destination: string;
    start_date: string;
    end_date: string;
    timezone: string;
    description?: string;
  },
) {
  const created = await page.request.post(
    "http://localhost:18080/api/v1/trips",
    {
      headers: { Authorization: "Bearer e2e-user-a" },
      data,
    },
  );
  expect(created.status()).toBe(201);
  const { data: trip } = await created.json();
  await page.goto(`/trips/${trip.id}`);
}

export async function openSavedPlaces(page: Page) {
  const url = new URL(page.url());
  url.searchParams.set("places", "saved");
  url.hash = "discover";
  if (url.href === page.url()) await page.reload();
  else await page.goto(url.href);
}
