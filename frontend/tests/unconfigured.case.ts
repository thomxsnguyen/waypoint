import { expect, test } from "./fixtures/test";
import { create, login } from "./fixtures/traveler";

test("when Gmail credentials are absent, travelers can still add reservations", async ({
  page,
}) => {
  const trip = await create(page);
  await login(page, "/trips/" + trip.id);
  const bookings = page.getByRole("region", { name: "Your bookings" });
  await bookings.getByRole("button", { name: "Import from Gmail" }).click();
  await expect(bookings).toContainText(
    "Gmail import hasn’t been configured yet",
  );
  await expect(
    bookings.getByRole("button", { name: "Connect Gmail" }),
  ).toHaveCount(0);
  await bookings.getByRole("link", { name: /Manage reservations/ }).click();
  await page.getByRole("button", { name: "Add reservation" }).click();
  await expect(
    page.getByRole("dialog").getByLabel("Reservation name"),
  ).toBeEditable();
});
