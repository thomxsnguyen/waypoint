import { test, expect, type Page } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Day, FlightSegment, Organizer } from "../lib/types";

type Reservation = Organizer["reservations"][number];

async function addBookings(page: Page, path: string, bookings: Reservation[]) {
  const organizer: Organizer = await read(page, path + "/organizer");
  const reply = await page.request.put(base + path + "/organizer", {
    headers,
    data: {
      ...organizer,
      reservations: [...organizer.reservations, ...bookings],
    },
  });
  expect(reply.status()).toBe(200);
  return ((await read(page, path + "/organizer")) as Organizer).reservations;
}

function flight(name: string, segments: FlightSegment[]): Reservation {
  return {
    kind: "Flight",
    name,
    date: segments[0].departure_date!,
    reference: "",
    details: { segments },
  };
}

async function openDay(page: Page, path: string, n: number) {
  const days: Day[] = await read(page, path + "/days");
  const loaded = page.waitForResponse(
    (r) => r.url() === base + path + "/organizer" && r.status() === 200,
  );
  await page.goto(path + "/itinerary?day=" + days[n - 1].id);
  await loaded;
  await expect(
    page.getByRole("heading", { name: new RegExp("^Day " + n + " —") }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Plan this day" }),
  ).toBeEnabled();
  return page
    .getByRole("region", { name: "Day reservations" })
    .getByRole("link");
}

test.describe("Date line and skipped calendar dates", () => {
  test.use({
    timezoneId: "Pacific/Honolulu",
    viewport: { width: 390, height: 844 },
  });
  test("a two-date jump shows the middle day in transit, never the layover", async ({
    page,
  }) => {
    const trip = await create(page, {
      ...tokyo,
      destination: "Singapore",
      start_date: "2028-02-28",
      end_date: "2028-03-04",
      timezone: "Asia/Singapore",
    });
    const path = "/trips/" + trip.id;
    await addBookings(page, path, [
      flight("Island connection", [
        {
          origin: "SFO",
          destination: "SIN",
          departure_date: "2028-02-28",
          departure_time: "22:40",
          arrival_date: "2028-03-01",
          arrival_time: "07:50",
        },
        {
          origin: "SIN",
          destination: "SGN",
          departure_date: "2028-03-04",
          departure_time: "08:30",
          arrival_date: "2028-03-04",
          arrival_time: "09:35",
        },
      ]),
    ]);
    await login(page, path);
    const links = await openDay(page, path, 1);
    await expect(links).toContainText(["Takeoff from SFO · 22:40"]);
    const next = page.getByRole("button", { name: "Next day" });
    await next.click();
    await expect(
      page.getByRole("heading", { name: /Day 2 — Tuesday, February 29/ }),
    ).toBeVisible();
    await test.info().attach("flight-day", {
      body: await page
        .getByRole("region", { name: "Daily itinerary" })
        .screenshot(),
      contentType: "image/png",
    });
    await expect(links).toContainText(["In transit · SFO → SIN"], {
      timeout: 3000,
    });
    await expect(links).not.toContainText("All day");
    await next.click();
    await expect(links).toContainText(["Landing at SIN · 07:50"]);
    for (const d of [4, 5]) {
      await next.click();
      await expect(
        page.getByRole("heading", { name: new RegExp("^Day " + d + " —") }),
      ).toBeVisible();
      await expect(links).toHaveCount(0);
    }
    await next.click();
    await expect(links).toContainText([
      "Takeoff from SIN · 08:30",
      "Landing at SGN · 09:35",
    ]);
  });
});
