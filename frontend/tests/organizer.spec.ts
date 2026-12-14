import { openTrip } from "./fixtures/trip";
import { mapsScript } from "./fixtures/maps";
import { expect, test, type Page } from "./fixtures/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://maps.googleapis.com/maps/api/js?**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: mapsScript }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
});

function reservations(page: Page) {
  return page
    .getByRole("region", { name: "Reservations" })
    .getByRole("article");
}

async function addReservation(
  page: Page,
  name: string,
  date: string,
  address?: string,
) {
  await page
    .getByRole("button", { name: "Add reservation", exact: true })
    .click();
  await page.getByLabel("Reservation name").fill(name);
  await page.getByLabel("Date", { exact: true }).fill(date);
  if (address) {
    await page.getByRole("combobox", { name: "Type" }).selectOption("Airbnb");
    await page.getByLabel("Address").fill(address);
  }
  await page.getByRole("button", { name: "Save reservation" }).click();
  await expect(reservations(page).filter({ hasText: name })).toBeVisible();
}

test("reservations stay with their trip and removing a sorted row removes the right booking", async ({
  page,
}) => {
  const details = {
    destination: "June Lake",
    start_date: "2026-11-20",
    end_date: "2026-11-22",
    timezone: "America/Los_Angeles",
  };
  await openTrip(page, { ...details, name: "Lake weekend" });
  await page.getByRole("link", { name: "Organizer" }).click();
  await expect(
    page.getByRole("button", { name: "Add reservation", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Reservation name")).toBeHidden();
  await addReservation(page, "Flight home", details.end_date);
  const address = "42 Boulder Drive #3, June Lake, CA 93529";
  await addReservation(page, "Lakeside cabin", details.start_date, address);
  const firstTrip = page.url();
  const rows = reservations(page);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Lakeside cabin");
  await expect(rows.last()).toContainText("Flight home");
  const map = rows
    .first()
    .getByRole("link", { name: `Open ${address} in Google Maps` });
  await expect(map).toHaveAttribute(
    "href",
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
  );
  await expect(
    rows.first().getByRole("link", { name: /View details/ }),
  ).toHaveAttribute("href", /\/bookings\//);

  await page.setViewportSize({ width: 320, height: 760 });
  await expect(map).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTrip(page, { ...details, name: "Other plans" });
  await page.getByRole("link", { name: "Organizer" }).click();
  await addReservation(page, "Different flight", details.start_date);
  await expect(rows).toHaveCount(1);

  await page
    .getByRole("combobox", { name: "Switch trip" })
    .selectOption(new URL(firstTrip).pathname.split("/")[2]);
  await expect(page).toHaveURL(firstTrip);
  await expect(rows).toHaveCount(2);
  await rows
    .first()
    .getByRole("button", { name: /Remove/ })
    .click();
  await page.getByRole("button", { name: "Remove booking", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Flight home");
});

test("organizer persists across reload, searches the trip destination and exports the itinerary", async ({
  page,
}) => {
  await openTrip(page, {
    name: "Travel management",
    destination: "Tokyo",
    start_date: "2026-12-02",
    end_date: "2026-12-03",
    timezone: "Asia/Tokyo",
  });
  await page.getByRole("link", { name: "Organizer" }).click();
  await page.getByLabel("Budget (USD)").fill("100");
  await page.getByRole("button", { name: "Set budget" }).click();
  await expect(page.getByLabel("Expense", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Add expense", exact: true }).click();
  await page.getByLabel("Expense", { exact: true }).fill("Lunch");
  await page.getByLabel("Category").fill("Food");
  await page.getByLabel("Amount (USD)").fill("12.50");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText(/Remaining \$87.50/)).toBeVisible();
  await addReservation(page, "Night flight", "2026-12-02");
  await expect(page.getByRole("heading", { name: "Packing list" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "Additional destinations" }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/Night flight/)).toBeVisible();
  await expect(page.getByText("Lunch", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Food", { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
  await page.getByRole("link", { name: "Trip planner" }).click();
  const searched = page.waitForResponse(
    (r) => r.url().includes("destination=Tokyo") && r.status() === 200,
  );
  await page.getByLabel("Search places").fill("museum");
  await searched;
  await page
    .getByRole("article")
    .first()
    .getByRole("button", { name: "Save to trip" })
    .click();
  await expect(
    page.getByRole("button", { name: "✓ Saved", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add activity" }).click();
  await page.getByText("Link a saved place").click();
  await page
    .getByRole("combobox", { name: /^Saved place/ })
    .selectOption({ label: "Tokyo National Museum" });
  await page.getByLabel("Notes", { exact: true }).fill("Collect tickets");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add activity" })
    .click();
  await expect(page.locator(".activity-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Export itinerary" }).click();
  await expect(
    page.getByRole("button", { name: "Print or save PDF" }),
  ).toBeEnabled();
  await expect(page.getByText("Collect tickets")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("heading", { name: "Dec 2, 2026" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dec 3, 2026" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print or save PDF" }),
  ).toBeHidden();
});
