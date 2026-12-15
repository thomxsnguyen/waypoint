import { test, expect, type Page } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Organizer } from "../lib/types";

const rows = (page: Page) =>
  page.getByRole("region", { name: "Reservations" }).getByRole("article");
const organizer = (id: string) => "/trips/" + id + "/organizer";
const initial: Organizer["reservations"] = [
  {
    kind: "Flight",
    name: "Evening arrival",
    reference: "TRIP-123",
    date: tokyo.start_date,
    details: {
      provider: "United Airlines",
      total: "USD 1,050.04",
      segments: [
        {
          origin: "LAX",
          destination: "HND",
          departure_date: tokyo.start_date,
          flight_number: "UA110",
          passengers: ["Sofía Day", "Jo Lee"],
        },
      ],
    },
  },
  {
    kind: "Hotel",
    name: "Hill House",
    reference: "STAY12",
    date: "2030-04-11",
    details: {
      checkout: "2030-04-14",
      total: "JPY 62500",
      provider: "Booking.com",
    },
  },
  {
    kind: "Other",
    name: "Cancelled dinner",
    date: tokyo.end_date,
    status: "cancelled",
    reference: "NO42",
    details: { total: "$18.00" },
  },
];
async function seed(page: Page) {
  const id = (await create(page)).id;
  const path = organizer(id);
  const response = await page.request.put(base + path, {
    headers,
    data: {
      ...(await read(page, path)),
      reservations: initial,
      budget: 120000,
    },
  });
  expect(response.status()).toBe(200);
  const saved: Organizer = (await response.json()).data;
  return { id, path, saved };
}

test("search and combine filters across provider names, dates, reference codes, airports and flight passengers", async ({
  page,
}) => {
  const { path, saved } = await seed(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await login(page, path);
  const results = rows(page);
  await expect(results).toHaveCount(3);
  const search = page.getByRole("searchbox", { name: "Search reservations" });
  const filter = page.getByLabel("Filter reservations");
  for (const term of ["trip123", "hnd ua110", "UNITED", "sofia day"]) {
    await search.fill(term);
    await expect(results).toHaveCount(1);
    await expect(results).toContainText("Evening arrival");
  }
  await filter.selectOption("Hotel");
  await expect(page.getByText("No matching reservations")).toBeVisible();
  await search.fill("2030-04-14");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Hill House");
  await filter.selectOption("cancelled");
  await expect(results).toContainText("Cancelled dinner");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(results).toHaveCount(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(await read(page, path)).toEqual(saved);
});

test("move reviews the destination, can be cancelled, and refreshes both open itineraries", async ({
  page,
  context,
}) => {
  const { id, path, saved } = await seed(page);
  const dest = await create(page, {
    ...tokyo,
    name: "Shared dates",
    destination: "Osaka",
  });
  const later = await create(page, {
    ...tokyo,
    name: "Later vacation",
    start_date: "2030-05-10",
    end_date: "2030-05-14",
  });
  const from = await context.newPage();
  const to = await context.newPage();
  await login(from, "/trips/" + id + "/itinerary");
  await login(to, "/trips/" + dest.id + "/itinerary");
  await expect(
    from.getByRole("region", { name: "Day reservations" }),
  ).toContainText("Evening arrival");
  await expect(
    to.getByRole("button", { name: "Plan this day", exact: true }),
  ).toBeVisible();
  await login(page, path);
  const move = page.getByRole("button", {
    name: "Move Evening arrival",
    exact: true,
  });
  await move.click();
  const dialog = page.getByRole("dialog", { name: "Move reservation" });
  const destination = dialog.getByLabel("Move to");
  const confirm = dialog.getByRole("button", { name: "Move booking" });
  await expect(confirm).toBeDisabled();
  await destination.selectOption(later.id);
  await expect(dialog).toContainText("outside these trip dates");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await read(page, path)).toEqual(saved);
  await move.click();
  await destination.selectOption(dest.id);
  await expect(dialog).toContainText("Osaka");
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(rows(page)).toHaveCount(2);
  await expect(
    to.getByRole("region", { name: "Day reservations" }),
  ).toContainText("Evening arrival");
  await expect(
    from.getByRole("region", { name: "Day reservations" }),
  ).toHaveCount(0);
  expect((await read(page, path)).reservations).toEqual(
    saved.reservations.slice(1),
  );
  expect((await read(page, organizer(dest.id))).reservations).toEqual([
    saved.reservations[0],
  ]);
  await page.getByRole("link", { name: /View Shared dates/ }).click();
  await expect(page).toHaveURL(organizer(dest.id));
  await expect(rows(page)).toContainText("Evening arrival");
});

test("manual flights retain their own passenger names after editing and reload", async ({
  page,
}) => {
  const id = (await create(page)).id;
  const path = organizer(id);
  await login(page, path);
  await page.getByRole("button", { name: "Add reservation" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Type").selectOption("Flight");
  await form.getByLabel("Reservation name").fill("Return flight");
  await form.getByLabel("Date", { exact: true }).fill(tokyo.end_date);
  await form.getByLabel("Passengers").fill("Lee, Jo\nMia Day");
  await form.getByRole("button", { name: "Save reservation" }).click();
  await expect(rows(page)).toContainText("Lee, Jo · Mia Day");
  await page.getByRole("button", { name: "Edit Return flight" }).click();
  await expect(form.getByLabel("Passengers")).toHaveValue("Lee, Jo\nMia Day");
  await form.getByLabel("Passengers").fill("Lee, Jo");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await page
    .getByRole("searchbox", { name: "Search reservations" })
    .fill("Lee");
  await expect(rows(page)).toContainText("Return flight");
  expect((await read(page, path)).reservations[0].details.passengers).toEqual([
    "Lee, Jo",
  ]);
});
