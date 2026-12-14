import { expect, test } from "./fixtures/test";
import { base, create, headers, login, read } from "./fixtures/traveler";
import type { Day, Organizer } from "../lib/types";

test("Plan this day keeps a timed booking and leaves time on both sides after reload", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const organizer: Organizer = await read(page, path + "/organizer");
  const save = await page.request.put(base + path + "/organizer", {
    headers,
    data: {
      ...organizer,
      reservations: [
        {
          kind: "Restaurant",
          name: "Brunch in Ueno",
          date: trip.start_date,
          details: { arrival_time: "10:00", departure_time: "11:30" },
          reference: "QA-BOOKING",
        },
      ],
    },
  });
  expect(save.status()).toBe(200);
  const saved: Organizer = (await save.json()).data;

  await login(page, path + "/itinerary");
  const bookings = page.getByRole("region", { name: "Day reservations" });
  await expect(bookings).toContainText("Brunch in Ueno");
  await expect(bookings).toContainText(/10:00.*11:30/);
  await page
    .getByRole("button", { name: "Plan this day", exact: true })
    .click();
  const visits = page
    .getByRole("region", { name: "Daily itinerary" })
    .getByRole("listitem");
  await expect(visits).toHaveCount(2);
  await page.reload();
  await expect(bookings).toContainText("Brunch in Ueno");
  await expect(visits).toContainText(["09:00", "11:45"]);

  const days: Day[] = await read(page, path + "/days");
  expect(days[0].activities).toMatchObject([
    { start_time: "09:00", duration_minutes: 45 },
    { start_time: "11:45", duration_minutes: 60 },
  ]);
  expect(days.slice(1).every((day) => day.activities.length === 0)).toBe(true);
  expect(await read(page, path + "/organizer")).toEqual(saved);
});

test("a flight across three dates leaves the travel days open and planning resumes after landing", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const organizer: Organizer = await read(page, path + "/organizer");
  const save = await page.request.put(base + path + "/organizer", {
    headers,
    data: {
      ...organizer,
      reservations: [
        {
          kind: "Flight",
          name: "Long-haul flight",
          date: trip.start_date,
          details: {
            departure_time: "07:30",
            checkout: "2030-04-12",
            arrival_time: "10:30",
          },
        },
      ],
    },
  });
  expect(save.status()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, path + "/organizer?planning=1");
  await page.getByRole("button", { name: "Plan open days" }).click();
  await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
  const reservations = page.getByRole("region", { name: "Day reservations" });
  await expect(reservations).toContainText(/Takeoff.*07:30/);
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(reservations).toContainText(/In transit.*All day/);
  await page
    .getByRole("button", { name: "Plan this day", exact: true })
    .click();
  await expect(
    page.getByText(/Day 2 has no room for extra visits/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(reservations).toContainText(/Landing.*10:30/);
  const days: Day[] = await read(page, path + "/days");
  expect(days.map((d) => d.activities.length)).toEqual([0, 0, 2, 2, 2]);
  expect(days[2].activities[0].start_time).toBe("10:45");
});
