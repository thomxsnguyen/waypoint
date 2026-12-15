import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import { test, expect } from "./fixtures/test";
import { openTrip } from "./fixtures/trip";

test("booking import choices adapt to the card width and restore keyboard focus", async ({
  page,
}) => {
  const trip = await create(page, {
    ...tokyo,
    destination: "Minamitsuru District, Yamanashi Prefecture, Japan",
  });
  const path = "/trips/" + trip.id;
  await login(page, path);
  const panel = page.getByRole("region", { name: "Your bookings" });
  const gmail = panel.getByRole("button", { name: "Import from Gmail" });
  const paste = panel.getByRole("button", { name: "Paste or upload" });
  const manage = panel.getByRole("link", { name: "Manage reservations" });
  await expect(gmail).toBeEnabled();
  await expect(paste).toHaveAccessibleDescription(/PDF or screenshot/);
  await expect(manage).toHaveAttribute("href", path + "/organizer");
  await expect(panel).toContainText(trip.destination);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(manage).toBeVisible();
    // Measure both buttons in the same frame during the page entrance animation.
    const [first, second] = await gmail
      .or(paste)
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getBoundingClientRect().toJSON()),
      );
    if (width === 1440) {
      expect(first.y).toBe(second.y);
      expect(first.x + first.width).toBeLessThan(second.x);
    } else {
      expect(first.x).toBe(second.x);
      expect(first.y + first.height).toBeLessThan(second.y);
    }
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  }
  await paste.press("Enter");
  await expect(panel.getByLabel("Paste confirmation")).toBeEditable();
  await panel.getByRole("button", { name: "Close" }).press("Enter");
  await expect(paste).toBeFocused();
});

test("booking details keep the stay and actions readable at narrow widths", async ({
  page,
}) => {
  await page.route("https://accounts.google.com/gsi/client", (r) =>
    r.fulfill({ contentType: "application/javascript", body: " " }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: "Mammoth Lakes trip",
    destination: "Mammoth Lakes",
    start_date: "2026-11-20",
    end_date: "2026-11-22",
    timezone: "America/Los_Angeles",
  });
  const base = page.url();
  const url =
    "http://localhost:18080/api/v1" + new URL(base).pathname + "/organizer";
  const headers = { Authorization: "Bearer e2e-user-a" };
  const { data } = await (await page.request.get(url, { headers })).json();
  const booking = {
    source_hash: "b".repeat(64),
    name: "Reservation for The Juniper Two-Bedroom Suite (Unit 6), Nov 20 – 22",
    kind: "Airbnb",
    reference: "",
    date: "2026-11-20",
    details: {
      checkout: "2026-11-22",
      arrival_time: "3:00 PM",
      departure_time: "11:00 AM",
      address: "42 Boulder Drive, June Lake, CA 93529",
      guests: "6",
    },
  };
  const result = await page.request.put(url, {
    headers,
    data: { ...data, reservations: [booking] },
  });
  expect(result.ok()).toBeTruthy();
  const { data: saved } = await result.json();
  await page.reload();
  const overview = page.getByRole("region", { name: "Your bookings" });
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 950 });
    await expect(overview).toContainText("Airbnb · Nov 20, 2026 at 3:00 PM");
    await expect(overview).toContainText(
      "Check-out · Nov 22, 2026 at 11:00 AM",
    );
    expect(
      await overview.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
  await page.goto(base + "/bookings/" + saved.reservations[0].id);
  const card = page.getByRole("article");
  await expect(card.getByRole("heading")).toHaveText(
    "The Juniper Two-Bedroom Suite (Unit 6)",
  );
  await expect(card.getByText("6 guests")).toBeVisible();
  await expect(card.getByText("No reference saved")).toHaveCount(0);
  await expect(
    card.getByRole("link", { name: "Find in Gmail" }),
  ).toHaveAttribute("href", /mail\.google\.com/);
  await expect(
    card.getByRole("button", { name: "Refresh from Gmail" }),
  ).toBeEnabled();
  const mapLink = card.getByRole("link", {
    name: `Open ${booking.details.address} in Google Maps`,
  });
  await page
    .context()
    .route("https://www.google.com/maps/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "Map preview" }),
    );
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [1280, 390, 320, 960, 961, 1024]) {
    await page.setViewportSize({ width, height: 950 });
    if (width === 1280 || width === 320) {
      const popup = page.waitForEvent("popup");
      await mapLink.click();
      const map = await popup;
      await map.waitForLoadState();
      const target = new URL(map.url());
      expect(target.origin + target.pathname).toBe(
        "https://www.google.com/maps/search/",
      );
      expect(target.searchParams.get("api")).toBe("1");
      expect(target.searchParams.get("query")).toBe(booking.details.address);
      await map.close();
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(
      card.getByRole("link", { name: "Manage reservations" }),
    ).toBeInViewport();
    await expect(card.locator("time")).toHaveCount(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("Overview removes only the confirmed booking and respects newer Organizer changes", async ({
  page,
}) => {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  const url = path + "/organizer";
  const initial = await read(page, url);
  const reservations = ["Later stay", "First stay"].map((name, i) => ({
    name,
    kind: "Hotel",
    date: i ? "2030-04-10" : "2030-04-11",
    reference: "",
  }));
  const saved = await page.request.put(base + url, {
    headers,
    data: { ...initial, reservations },
  });
  expect(saved.ok()).toBeTruthy();
  await login(page, path);
  const panel = page.getByRole("region", { name: "Your bookings" });
  const remove = panel.getByRole("button", {
    name: "Remove First stay from trip",
  });
  const dialog = page.getByRole("dialog", { name: "Remove booking?" });
  const confirm = dialog.getByRole("button", { name: "Remove booking" });
  await expect(panel).not.toContainText("Check-out");
  await remove.click();
  await dialog.getByRole("button", { name: "Keep booking" }).click();
  expect((await read(page, url)).reservations).toHaveLength(2);
  await remove.click();
  const newer = await page.request.put(base + url, {
    headers,
    data: { ...(await saved.json()).data, budget: 15000 },
  });
  expect(newer.ok()).toBeTruthy();
  await confirm.click();
  await expect(panel.getByRole("alert")).toContainText("Another tab");
  await expect(remove).toBeVisible();
  await page.setViewportSize({ width: 375, height: 850 });
  await remove.click();
  await confirm.click();
  await expect(remove).toHaveCount(0);
  await expect(panel).toContainText("Later stay");
  const current = await read(page, url);
  expect(current.budget).toBe(15000);
  expect(current.reservations.map((r: { name: string }) => r.name)).toEqual([
    "Later stay",
  ]);
  await page.reload();
  await expect(panel).toContainText("Later stay");
  await expect(remove).toHaveCount(0);
});
