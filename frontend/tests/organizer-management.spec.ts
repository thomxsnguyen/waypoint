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

const offer = (page: Page, name: string) =>
  rows(page)
    .filter({ hasText: name })
    .getByRole("button", { name: "Add to budget" });

test("booking cost is opt-in, splits to the cent once and survives removing the flight", async ({
  page,
}) => {
  const { path, saved } = await seed(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await login(page, path);
  await expect(rows(page)).toHaveCount(3);
  await expect(offer(page, "Cancelled dinner")).toHaveCount(0);
  await offer(page, "Evening arrival").click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Expense", { exact: true })).toHaveValue(
    "Evening arrival",
  );
  await expect(form.getByLabel("Category")).toHaveValue("Flight");
  await expect(form.getByLabel("Amount (USD)")).toHaveValue("1050.04");
  await form.getByLabel("Split evenly").check();
  const names = form.getByLabel("Traveler names");
  await expect(names).toHaveValue("Sofía Day\nJo Lee");
  await names.fill("Jo Lee\nJO LEE");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("alert")).toContainText("distinct name");
  expect(await read(page, path)).toEqual(saved);
  await names.fill("Sofía Day\nJo Lee\nMia");
  const shares = ["$350.02", "$350.01", "$350.01"];
  await expect(form.locator("dd")).toHaveText(shares);
  await form.getByRole("button", { name: "Save expense" }).dblclick();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(rows(page).first()).toContainText("In budget · $1,050.04");
  await expect(offer(page, "Evening arrival")).toHaveCount(0);
  const budget = page.getByRole("region", { name: "Trip budget" });
  await expect(budget.getByRole("status")).toHaveText("Remaining $149.96");
  await budget.getByText("Split between 3 travelers").click();
  await expect(budget.locator("li dd")).toHaveText(shares);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const expense = {
    name: "Evening arrival",
    category: "Flight",
    cents: 105004,
    travelers: ["Sofía Day", "Jo Lee", "Mia"],
  };
  expect((await read(page, path)).expenses).toEqual([
    { ...expense, reservation_id: saved.reservations[0].id },
  ]);
  await rows(page)
    .getByRole("button", { name: "Remove Evening arrival" })
    .click();
  await expect(form).toContainText("expense stays");
  await form.getByRole("button", { name: "Remove booking" }).click();
  await expect(form).toBeHidden();
  expect((await read(page, path)).expenses).toEqual([expense]);
});

test("foreign amounts require USD input and moving a stay leaves its expense in the original trip", async ({
  page,
}) => {
  const { path } = await seed(page);
  const target = await create(page, { ...tokyo, name: "Stay elsewhere" });
  await login(page, path);
  await offer(page, "Hill House").click();
  const form = page.getByRole("dialog");
  await expect(form).toContainText("JPY 62500");
  await expect(form).toContainText("doesn’t convert currencies");
  await expect(form.getByLabel("Amount (USD)")).toHaveValue("");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByLabel("Amount (USD)")).toBeFocused();
  await form.getByLabel("Amount (USD)").fill("420");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form).toBeHidden();
  await page
    .getByRole("button", { name: "Move Hill House", exact: true })
    .click();
  await form.getByLabel("Move to").selectOption(target.id);
  await expect(form).toContainText("recorded expense stays");
  await form.getByRole("button", { name: "Move booking" }).click();
  await expect(form).toBeHidden();
  expect((await read(page, path)).expenses).toEqual([
    { name: "Hill House", category: "Hotel", cents: 42000 },
  ]);
  expect((await read(page, organizer(target.id))).expenses).toEqual([]);
});

test("review a possible manual duplicate and link its original named split without charging twice", async ({
  page,
}) => {
  const { path, saved } = await seed(page);
  await login(page, path);
  await page.getByRole("button", { name: "Add expense" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Expense", { exact: true }).fill("Evening arrival");
  await form.getByLabel("Category").fill("Transport");
  await form.getByLabel("Amount (USD)").fill("1050.04");
  await form.getByLabel("Split evenly").check();
  await form.getByLabel("Traveler names").fill("Ivy\nAda");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form).toBeHidden();
  const original = {
    name: "Evening arrival",
    category: "Transport",
    cents: 105004,
    travelers: ["Ivy", "Ada"],
  };
  expect((await read(page, path)).expenses).toEqual([original]);
  await offer(page, "Evening arrival").click();
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("alert")).toContainText("Possible duplicate");
  expect((await read(page, path)).expenses).toEqual([original]);
  await form.getByRole("button", { name: "Link existing expense" }).click();
  await expect(form).toBeHidden();
  expect((await read(page, path)).expenses).toEqual([
    { ...original, reservation_id: saved.reservations[0].id },
  ]);
});

test("second organizer tab cannot charge the same reservation again on retry", async ({
  page,
  context,
}) => {
  const { path, saved } = await seed(page);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await login(tab, path);
    await offer(tab, "Evening arrival").click();
  }
  const save = (tab: Page) =>
    tab.getByRole("dialog").getByRole("button", { name: "Save expense" });
  const [first, second] = await Promise.all(
    [page, other].map(async (tab) => {
      const response = tab.waitForResponse(
        (r) => r.url().endsWith(path) && r.request().method() === "PUT",
      );
      await save(tab).click();
      return { tab, status: (await response).status() };
    }),
  );
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  const conflict = (first.status === 409 ? first : second).tab;
  await save(conflict).click();
  await expect(conflict.getByRole("dialog").getByRole("alert")).toContainText(
    "already in the budget",
  );
  const latest = await read(page, path);
  expect(latest.revision).toBe(saved.revision + 1);
  expect(latest.expenses).toEqual([
    {
      name: "Evening arrival",
      category: "Flight",
      cents: 105004,
      reservation_id: saved.reservations[0].id,
    },
  ]);
});

test("a pasted flight offers its cost on Overview and keeps the recorded expense after cancellation", async ({
  page,
}) => {
  const id = (await create(page)).id;
  const path = organizer(id);
  await login(page, "/trips/" + id);
  const review = async (text: string) => {
    await page.getByRole("button", { name: "Paste or upload" }).click();
    await page.getByLabel("Paste confirmation").fill(text);
    await page.getByRole("button", { name: "Review confirmation" }).click();
    await page.getByRole("checkbox").check();
  };
  await review(
    "Your flight itinerary\nConfirmation code: JET712\nUA811 LAX → HND\nDeparture: Apr 9, 2030 10:05\nArrival: Apr 10, 2030 15:00\nPassenger: Jordan Lee\nTotal paid: USD 435.90",
  );
  await page.getByRole("button", { name: "Import selected (1)" }).click();
  await page
    .getByRole("link", { name: /Review booking costs in Organizer/ })
    .click();
  await expect(page).toHaveURL(path + "#reservations-heading");
  const extracted = await read(page, path);
  expect(extracted.expenses).toEqual([]);
  await rows(page).getByRole("button", { name: "Add to budget" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Amount (USD)")).toHaveValue("435.9");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form).toBeHidden();
  const paid = await read(page, path);
  expect(paid.expenses).toMatchObject([
    { reservation_id: extracted.reservations[0].id, cents: 43590 },
  ]);
  await review("Flight cancelled\nConfirmation code: JET712");
  await page
    .getByRole("button", { name: "Apply selected changes (1)" })
    .click();
  await expect(rows(page)).toContainText("Review any refund");
  await expect(
    rows(page).getByRole("button", { name: "Add to budget" }),
  ).toHaveCount(0);
  expect((await read(page, path)).expenses).toEqual(paid.expenses);
});
