import { test, expect, type Page } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";

async function ownerTrip(page: Page) {
  const details = { ...tokyo, description: "Owner travel notes" };
  const trip = await create(page, details);
  const path = "/trips/" + trip.id;
  const [day] = await read(page, path + "/days");
  const added = await page.request.post(
    base + "/days/" + day.id + "/activities",
    {
      headers,
      data: { name: "Tea by the river" },
    },
  );
  expect(added.status()).toBe(201);
  await login(page, path);
  const share = page.getByRole("button", { name: "Share", exact: true });
  await share.click();
  const dialog = page.getByRole("dialog", { name: "Share trip" });
  await expect(dialog).toBeVisible();
  return { path, share, dialog };
}

async function visitInvite(guest: Page, url: string) {
  await guest.goto(url);
  await guest.getByRole("button", { name: "Sign in as traveler B" }).click();
  await guest.getByLabel("Your name").fill("Alex");
}

async function submitInvite(guest: Page) {
  await guest.getByRole("button", { name: "Join trip" }).click();
}

async function privateControlsHidden(guest: Page) {
  await expect(
    guest.getByRole("button", {
      name: /^(Share|Edit trip|Delete trip|Ask Waypoint|Plan this day|Import from Gmail)$/,
    }),
  ).toHaveCount(0);
  await expect(guest.getByRole("link", { name: "Organizer" })).toHaveCount(0);
  await expect(guest.getByText("Owner travel notes")).toHaveCount(0);
}

test("sharing a link requires opt-in and changes an open guest's access without reloading", async ({
  page,
  context,
}) => {
  const { path, dialog } = await ownerTrip(page);
  // Only the operating system clipboard is stubbed. The second tab has its
  // own sign-in and opens the exact link copied from the owner dialog.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    });
  });
  await dialog.getByLabel("Invite as").selectOption("viewer");
  await dialog.getByRole("button", { name: "Create link" }).click();
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByText(/Link copied/)).toBeVisible();
  const url = await page.evaluate(() => document.body.dataset.copied!);
  expect(url).toMatch(/^http:\/\/localhost:3100\/trips\/join#[\w-]{43}$/);
  const guest = await context.newPage();
  await visitInvite(guest, url);
  const pending = await read(page, path + "/sharing");
  expect(pending.members).toEqual([]);
  expect(pending.invites).toHaveLength(1);
  expect(pending.invites[0]).toMatchObject({ role: "viewer" });
  expect(JSON.stringify(pending)).not.toContain(new URL(url).hash.slice(1));
  await submitInvite(guest);
  await expect(guest).toHaveURL(path + "/itinerary");
  const schedule = guest.getByRole("region", { name: "Daily itinerary" });
  const add = schedule.getByRole("button", { name: "Add activity" });
  await expect(schedule).toContainText("Tea by the river");
  await privateControlsHidden(guest);
  await expect(add).toHaveCount(0);
  await expect(
    schedule.getByRole("button", { name: /^(Edit|Remove)$/ }),
  ).toHaveCount(0);
  const role = dialog.getByLabel("Role for Alex");
  await expect(role).toHaveValue("viewer");
  await expect(dialog.getByText("Pending links")).toHaveCount(0);

  await role.selectOption("editor");
  await expect(role).toHaveValue("editor");
  await expect(add).toBeEnabled();
  await privateControlsHidden(guest);
  await role.selectOption("viewer");
  await expect(role).toHaveValue("viewer");
  await expect(add).toHaveCount(0);
  await expect(schedule).toContainText("Tea by the river");
  await dialog.getByRole("button", { name: "Remove Alex" }).click();
  await expect(
    guest.getByRole("heading", { level: 1, name: "Trip unavailable" }),
  ).toBeVisible();
  await expect(guest.getByText("Tea by the river")).toHaveCount(0);
  await expect(role).toHaveCount(0);

  // Removing a collaborator must not make an already used link valid again.
  await guest.goto(url);
  await guest.getByLabel("Your name").fill("Alex");
  await submitInvite(guest);
  await expect(guest.getByRole("main").getByRole("alert")).toContainText(
    "already been used",
  );
  expect((await read(page, path + "/sharing")).members).toEqual([]);
});

test("editors can find a shared trip without seeing private bookings, jobs or owner controls", async ({
  page,
  context,
}) => {
  const { path, dialog } = await ownerTrip(page);
  await expect(dialog.getByLabel("Invite as")).toHaveValue("editor");
  await dialog.getByRole("button", { name: "Create link" }).click();
  const url = await dialog.getByLabel("Invitation link").inputValue();
  const guest = await context.newPage();
  const privateReads: string[] = [];
  guest.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/v1" + path + "/") &&
      /\/(organizer|jobs|sharing)$/.test(url.pathname)
    )
      privateReads.push(url.pathname);
  });
  await visitInvite(guest, url);
  await submitInvite(guest);
  await expect(
    guest.getByRole("button", { name: "Add activity" }),
  ).toBeEnabled();
  await guest.goto("/trips");
  await guest.getByRole("link", { name: /Shared with you · Editor/ }).click();
  await expect(
    guest.getByRole("heading", { level: 1, name: tokyo.name }),
  ).toBeVisible();
  await privateControlsHidden(guest);
  for (const suffix of ["/organizer", "/jobs", "/bookings/123"]) {
    await guest.goto(path + suffix);
    await expect(
      guest.getByRole("heading", {
        level: 2,
        name: "Private to the trip owner",
      }),
    ).toBeVisible();
    await privateControlsHidden(guest);
  }
  expect(privateReads).toEqual([]);
});

test("an owner can revoke an unused seven-day link after closing the dialog", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { path, share, dialog } = await ownerTrip(page);
  await dialog.getByRole("button", { name: "Create link" }).click();
  const url = await dialog.getByLabel("Invitation link").inputValue();
  const { invites } = await read(page, path + "/sharing");
  const remaining = Date.parse(invites[0].expires_at) - Date.now();
  expect(Math.abs(remaining - 7 * 86_400_000)).toBeLessThan(60_000);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await share.click();
  const revoke = dialog.getByRole("button", { name: "Revoke link" });
  await expect(revoke).toBeVisible();
  await expect(dialog.getByLabel("Invitation link")).toHaveCount(0);
  await revoke.click();
  await expect(revoke).toHaveCount(0);
  const guest = await context.newPage();
  await visitInvite(guest, url);
  await submitInvite(guest);
  await expect(guest.getByRole("main").getByRole("alert")).toContainText(
    "revoked",
  );
  expect(await read(page, path + "/sharing")).toEqual({
    invites: [],
    members: [],
  });
});
