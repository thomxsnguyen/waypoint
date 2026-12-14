import { expect, test, type Page } from "./fixtures/test";
import { create, login, read, tokyo } from "./fixtures/traveler";

const action = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function start(page: Page) {
  const path = "/trips/" + (await create(page)).id;
  await login(page, path);
  await page.getByRole("link", { name: "Organizer", exact: true }).click();
  await action(page, "Add reservation").click();
  await page.getByLabel("Reservation name").fill("Draft flight");
  await page.getByLabel("Date", { exact: true }).fill(tokyo.start_date);
  await page.getByLabel("Confirmation reference").fill("MYDRAFT");
  return path;
}

for (const intent of ["reload", "back"] as const) {
  test(
    "an unfinished reservation can survive a canceled " + intent,
    async ({ page }) => {
      const trip = await start(page);
      const warnings: string[] = [];
      page.on("dialog", async (dialog) => {
        warnings.push(dialog.type());
        await dialog.dismiss();
      });
      await page.evaluate((type) => {
        if (type === "reload") window.location.reload();
        else window.history.back();
      }, intent);
      await expect
        .poll(() => warnings, { timeout: 3000 })
        .toEqual([intent === "reload" ? "beforeunload" : "confirm"]);
      await expect(page).toHaveURL(trip + "/organizer");
      await expect(page.getByLabel("Reservation name")).toHaveValue(
        "Draft flight",
      );
      await expect(page.getByLabel("Confirmation reference")).toHaveValue(
        "MYDRAFT",
      );
      expect((await read(page, trip + "/organizer")).reservations).toEqual([]);
      await action(page, "Save reservation").click();
      await expect(
        page.getByText("Draft flight", { exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(trip);
      expect(warnings).toHaveLength(1);
      expect(
        (await read(page, trip + "/organizer")).reservations,
      ).toMatchObject([
        { name: "Draft flight", reference: "MYDRAFT", date: tokyo.start_date },
      ]);
    },
  );
}

test("confirming Back discards the draft without saving or trapping navigation", async ({
  page,
}) => {
  const trip = await start(page);
  const prompts: string[] = [];
  page.on("dialog", async (dialog) => {
    prompts.push(dialog.message());
    await dialog.accept();
  });
  await page.goBack();
  await expect(page).toHaveURL(trip);
  expect(prompts).toEqual(["Discard your unsaved reservation changes?"]);
  await page.getByRole("link", { name: "Organizer", exact: true }).click();
  await action(page, "Add reservation").click();
  await expect(page.getByLabel("Reservation name")).toHaveValue("");
  await page.goBack();
  await expect(page).toHaveURL(trip);
  expect(prompts).toHaveLength(1);
  expect((await read(page, trip + "/organizer")).reservations).toEqual([]);
});
