// Opt-in check against the loopback Ollama E2E server. No inbox or live places.
import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Day, Organizer, Trip } from "../lib/types";

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    userAgent: "WaypointQA/" + randomUUID(),
    proxy: { server: "http://127.0.0.1:1", bypass: "localhost,127.0.0.1" },
  });
  await page.route(/^https:/, (r) => r.fulfill({ status: 204 }));
  // Use the same live-model API for the page, its WebSocket and readback.
  await page.route("**/api/v1/**", (route) => {
    if (new URL(route.request().url()).origin !== "http://localhost:18081")
      return route.abort();
    return route.continue();
  });
  async function api<T>(
    path: string,
    method = "GET",
    data?: unknown,
  ): Promise<T> {
    const response = await page.request.fetch(
      "http://127.0.0.1:18081/api/v1" + path,
      {
        method,
        headers: { Authorization: "Bearer e2e-user-a" },
        data,
      },
    );
    expect(response.ok()).toBe(true);
    return (await response.json()).data;
  }

  const date = "2030-04-10";
  const trip = await api<Trip>("/trips", "POST", {
    name: "Arrival day",
    timezone: "Asia/Tokyo",
    destination: "Tokyo",
    start_date: date,
    end_date: "2030-04-11",
  });
  const path = "/trips/" + trip.id;
  const organizer = path + "/organizer";
  const saved = await api<Organizer>(organizer, "PUT", {
    ...(await api<Organizer>(organizer)),
    reservations: [
      {
        kind: "Flight",
        name: "Inbound",
        date,
        details: { departure_time: "07:00", arrival_time: "10:00" },
      },
      {
        kind: "Restaurant",
        name: "Lunch",
        date,
        details: { arrival_time: "11:30", departure_time: "12:30" },
      },
      {
        kind: "Hotel",
        name: "Check in",
        date,
        details: { arrival_time: "13:30", checkout: "2030-04-11" },
      },
    ],
  });

  await page.goto("http://localhost:3100" + path + "/itinerary");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  const bookings = page.getByRole("region", { name: "Day reservations" });
  await expect(bookings.getByRole("link")).toHaveCount(3);
  const generated = page.waitForResponse(
    (r) =>
      r.url().endsWith("/generate-plan") && r.request().method() === "POST",
    { timeout: 60000 },
  );
  const started = performance.now();
  await page
    .getByRole("button", { name: "Plan this day", exact: true })
    .click();
  const response = await generated;
  expect(response.status()).toBe(204);
  const planMs = Math.round(performance.now() - started);
  await page.reload();
  await expect(bookings.getByRole("link")).toHaveCount(3);
  const [today, tomorrow] = await api<Day[]>(path + "/days");
  expect(await api<Organizer>(organizer)).toEqual(saved);
  expect(tomorrow.activities).toHaveLength(0);
  // Only the first 60-minute slot between flight and lunch fits. The gap
  // between lunch and hotel is too short once both margins are reserved.
  expect(today.activities).toMatchObject([
    { start_time: "10:15", duration_minutes: 60 },
    { start_time: "13:45", duration_minutes: 60 },
  ]);
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }).getByRole("listitem"),
  ).toContainText(["10:15", "13:45"]);
  console.log(
    JSON.stringify({
      planMs,
      unchangedBookings: saved.reservations.length,
      visits: today.activities.map((a) => a.start_time),
    }),
  );
} finally {
  await browser.close();
}
