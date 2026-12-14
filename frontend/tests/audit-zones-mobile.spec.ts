import { test, expect } from "./fixtures/test";
import { create, login, tokyo } from "./fixtures/traveler";

test.use({ viewport: { width: 360, height: 900 } });

test("Connect Gmail remains clickable above mobile navigation when opening flight search", async ({
  page,
}) => {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
    google.accounts={oauth2:{initTokenClient:opts=>({requestAccessToken(){opts.callback({access_token:'synthetic', expires_in:3600})}})}};`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) =>
    route.fulfill({ json: {} }),
  );
  const trip = await create(page, {
    ...tokyo,
    start_date: "2028-01-31",
    end_date: "2028-02-03",
  });
  await login(page, "/trips/" + trip.id);
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("flights");
  const connect = card.getByRole("button", { name: "Connect Gmail" });
  await expect(connect).toBeEnabled();
  await test.info().attach("mobile-connect", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  // A normal Playwright click retries with scrolling. Check the actual hit
  // target first, without letting that behavior conceal a hidden action.
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const buttonBox = await connect.boundingBox();
  const navBox = await navigation.boundingBox();
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(navBox!.y);
  expect(
    await connect.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(
        document.elementFromPoint(x + width / 2, y + height / 2),
      );
    }),
  ).toBe(true);
  await connect.click({ timeout: 3200 });
  await expect(card.getByRole("status")).toContainText(
    "No new travel bookings",
  );
});
