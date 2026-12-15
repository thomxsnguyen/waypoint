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
  expect(days[2].activities[0].start_time).toBe("11:30");
});

test("a later flight suggests a time after check-in and existing visits, with a fresh check on save", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const [day]: Day[] = await read(page, path + "/days");
  const book = async (arrival: string, cancelled = false) => {
    const current: Organizer = await read(page, path + "/organizer");
    const result = await page.request.put(base + path + "/organizer", {
      headers,
      data: {
        ...current,
        reservations: [
          {
            kind: "Flight",
            name: "Incoming",
            date: trip.start_date,
            status: cancelled ? "cancelled" : undefined,
            details: {
              segments: [
                {
                  origin: "LAX",
                  destination: "HND",
                  departure_date: "2030-04-09",
                  departure_time: "10:00",
                  arrival_date: trip.start_date,
                  arrival_time: arrival,
                },
              ],
            },
          },
          {
            kind: "Hotel",
            name: "Inn",
            date: trip.start_date,
            details: { arrival_time: "17:00" },
          },
        ],
      },
    });
    expect(result.status()).toBe(200);
  };
  await book("13:00");
  for (const [name, start_time] of [
    ["Park", "14:30"],
    ["Dinner", "17:30"],
  ]) {
    expect(
      (
        await page.request.post(base + "/days/" + day.id + "/activities", {
          headers,
          data: { name, start_time, duration_minutes: 60 },
        })
      ).status(),
    ).toBe(201);
  }
  await book("16:00");
  await login(page, path + "/itinerary");
  const group = page.getByRole("region", { name: "Day reservations" });
  await expect(group).toContainText("Park at 14:30 overlaps travel.");
  await group.getByRole("button", { name: "Review 18:45" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("input[type=time]")).toHaveValue("18:45");
  expect((await read(page, path + "/days"))[0].activities[0].start_time).toBe(
    "14:30",
  );
  await book("18:00");
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(dialog).toContainText("leaves room for your reservations");
  await book("16:00");
  await page.reload();
  await group.getByRole("button", { name: "Review 18:45" }).click();
  await dialog.getByRole("button", { name: "Save activity" }).click();
  await expect(dialog).toBeHidden();
  await expect(group).not.toContainText("Flight conflict");
  expect((await read(page, path + "/days"))[0].activities[0].start_time).toBe(
    "18:45",
  );
  await book("21:00", true);
  await page.reload();
  await expect(group).toContainText("Inn");
  await expect(group).not.toContainText("Incoming");
  await expect(group).not.toContainText("Flight conflict");
});

test("each leg keeps its own travelers and drops a stale offset only on the edited clock", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  const o: Organizer = await read(page, path + "/organizer");
  const legs = [
    {
      origin: "LAX",
      destination: "HND",
      departure_date: "2030-04-09",
      departure_time: "10:05",
      departure_offset: "-07:00",
      arrival_date: "2030-04-10",
      arrival_time: "15:00",
      arrival_offset: "+09:00",
      passengers: ["Alex Lee"],
    },
    {
      origin: "HND",
      destination: "LAX",
      departure_date: "2030-04-14",
      departure_time: "19:30",
      departure_offset: "+09:00",
      arrival_date: "2030-04-14",
      arrival_time: "13:10",
      arrival_offset: "-07:00",
      passengers: ["Sam Kim"],
    },
  ];
  const result = await page.request.put(base + path + "/organizer", {
    headers,
    data: {
      ...o,
      reservations: [
        {
          kind: "Flight",
          name: "Two flights",
          date: "2030-04-09",
          source: "file",
          source_hash: "a".repeat(64),
          details: { segments: legs },
        },
      ],
    },
  });
  expect(result.status()).toBe(200);
  await login(page, path + "/organizer");
  await page.getByRole("button", { name: "Edit Two flights" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Departure and arrival").click();
  await dialog
    .getByLabel(/Passengers/)
    .first()
    .fill("Alex Lee\nRobin Park");
  await dialog.getByLabel("Arrival time").first().fill("15:45");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  const [saved] = (await read(page, path + "/organizer")).reservations;
  expect(saved.details.segments[0].arrival_offset).toBeUndefined();
  expect(saved.details.segments[0]).toMatchObject({
    arrival_time: "15:45",
    departure_offset: "-07:00",
    passengers: ["Alex Lee", "Robin Park"],
  });
  expect(saved.details.segments[1]).toEqual(legs[1]);
  await page.goto(path + "/bookings/" + saved.id);
  const segments = page
    .getByRole("list", { name: "Flight itinerary" })
    .getByRole("listitem");
  await expect(segments).toContainText(["Alex Lee · Robin Park", "Sam Kim"]);
  await expect(page.getByRole("link", { name: "Find in Gmail" })).toHaveCount(
    0,
  );
  await expect(page.getByText("Imported from a file")).toBeVisible();
});
