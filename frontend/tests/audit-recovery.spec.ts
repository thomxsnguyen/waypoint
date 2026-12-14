import { expect, test, type Page } from "./fixtures/test";
import { create, login, read, tokyo } from "./fixtures/traveler";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function start(page: Page) {
  const trip = await create(page);
  const path = "/trips/" + trip.id + "/organizer";
  await login(page, path);
  await expect(button(page, "Add reservation")).toBeVisible();
  return path;
}
async function draft(page: Page, ref = "TEST-123") {
  await button(page, "Add reservation").click();
  await page.getByLabel("Reservation name").fill("Tokyo departure");
  await page.getByLabel("Date", { exact: true }).fill(tokyo.start_date);
  await page.getByLabel("Confirmation reference").fill(ref);
  await button(page, "Save reservation").click();
}
async function importPanel(page: Page, script: string) {
  await start(page);
  await page.route("https://accounts.google.com/gsi/client", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `window.google=window.google||{};window.google.accounts={oauth2:{initTokenClient:o=>({requestAccessToken(){${script}}})}};`,
    }),
  );
  await button(page, "Import from Gmail").click();
  await button(page, "Connect Gmail").click();
}
test("F | the Organizer cannot delete a reservation on a single stray click", async ({
  page,
}) => {
  const path = await start(page);
  await draft(page);
  const remove = button(page, "Remove Tokyo departure");
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Remove booking?" });
  await expect(dialog).toBeVisible({ timeout: 2200 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect((await read(page, path)).reservations).toHaveLength(1);
  await remove.click();
  await button(page, "Cancel").click();
  await expect(remove).toBeVisible();
  await remove.click();
  await button(page, "Remove booking").click();
  await expect(page.getByText("No reservations yet")).toBeVisible();
  expect((await read(page, path)).reservations).toHaveLength(0);
});
test("F | re-entering the same manual flight only once per reference, different travelers allowed", async ({
  page,
}) => {
  const path = await start(page);
  await draft(page);
  await draft(page, "test123");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "already",
    { timeout: 2200 },
  );
  expect((await read(page, path)).reservations).toHaveLength(1);
  await page.getByLabel("Confirmation reference").fill("SECOND");
  await button(page, "Save reservation").click();
  await expect(page.getByRole("article")).toHaveCount(2);
  expect(
    (await read(page, path)).reservations.map(
      (r: { reference: string }) => r.reference,
    ),
  ).toEqual(["TEST-123", "SECOND"]);
});
test("A | closing the Google popup lets the traveler try again", async ({
  page,
}) => {
  let searches = 0;
  await page.route("https://gmail.googleapis.com/**", (r) => {
    searches++;
    return r.fulfill({ json: {} });
  });
  await importPanel(
    page,
    `if(!window.closedOnce){window.closedOnce=true;o.error_callback?.({type:"popup_closed"})}else{o.callback({access_token:"mock",expires_in:3600})}`,
  );
  await expect(button(page, "Connect Gmail")).toBeEnabled({ timeout: 2200 });
  await expect(page.getByRole("status")).toContainText(/Gmail|Google/);
  expect(searches).toBe(0);
  await button(page, "Connect Gmail").click();
  await expect(page.getByRole("status")).toContainText("0 emails checked");
  expect(searches).toBe(1);
});
test("F | stalled provider times out, resume retries the pending page", async ({
  page,
}) => {
  await page.clock.install();
  let calls = 0;
  let unblock!: () => void;
  const gate = new Promise<void>((r) => (unblock = r));
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    if (++calls === 1) await gate;
    await route.fulfill({ json: {} });
  });
  await importPanel(page, 'o.callback({access_token:"mock",expires_in:3600})');
  await expect.poll(() => calls).toBe(1);
  try {
    await page.clock.fastForward(61000);
    await expect(button(page, "Resume search")).toBeEnabled({ timeout: 2200 });
    await expect(page.getByRole("status")).toContainText("timed out");
  } finally {
    unblock();
  }
  await button(page, "Resume search").click();
  await expect(page.getByRole("status")).toContainText("0 emails checked");
  expect(calls).toBe(2);
});
test("B | a traveler can correct a saved reservation without losing its identity", async ({
  page,
}) => {
  const path = await start(page);
  await draft(page);
  await expect(page.getByRole("dialog")).toBeHidden();
  const before = await read(page, path);
  await expect(button(page, "Edit Tokyo departure")).toBeVisible({
    timeout: 2200,
  });
  await button(page, "Edit Tokyo departure").click();
  await page.getByLabel("Reservation name").fill("Later Tokyo departure");
  await page.getByText("Departure and arrival").click();
  await page.getByLabel("Departure time").fill("16:00");
  await page.getByLabel("Arrival time").fill("15:00");
  await button(page, "Save changes").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "overnight",
  );
  await page.getByLabel("Arrival date").fill("2030-04-11");
  await button(page, "Save changes").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("article")).toContainText(
    "Later Tokyo departure",
  );
  expect((await read(page, path)).reservations).toMatchObject([
    {
      ...before.reservations[0],
      name: "Later Tokyo departure",
      details: {
        arrival_time: "15:00",
        departure_time: "16:00",
        checkout: "2030-04-11",
      },
    },
  ]);
});
