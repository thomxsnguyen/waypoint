import { test, expect, type Page } from "./fixtures/test";
import { base, create, headers, login, read } from "./fixtures/traveler";

async function sharedTrip(owner: Page, guest: Page) {
  const trip = await create(owner);
  const path = "/trips/" + trip.id;
  const invite = await owner.request.post(base + path + "/invites", {
    headers,
    data: { role: "editor" },
  });
  expect(invite.status()).toBe(201);
  const { token } = (await invite.json()).data;
  const join = await guest.request.post(base + "/trip-invites/accept", {
    headers: { Authorization: "Bearer e2e-user-b" },
    data: { token, display_name: "Casey" },
  });
  expect(join.status()).toBe(200);
  await login(owner, path + "/itinerary");
  await guest.goto(path + "/itinerary");
  await guest.getByRole("button", { name: "Sign in as traveler B" }).click();
  for (const page of [guest, owner]) {
    await expect(
      page.getByRole("button", { name: "Add activity" }),
    ).toBeEnabled();
  }
  return path;
}
const stops = (page: Page) => page.locator(".activity-card");

async function add(page: Page, name: string) {
  await page.getByRole("button", { name: "Add activity" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to your day" });
  await dialog.getByLabel("Name the activity").fill(name);
  await dialog.getByRole("button", { name: "Add activity" }).click();
  await expect(dialog).toBeHidden();
}

test("two travelers add, review a conflicting edit, reorder and remove activities without refreshing", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  const path = await sharedTrip(page, guest);
  await add(guest, "Lunch");
  await expect(stops(page)).toContainText("Lunch");
  for (const actor of [page, guest]) {
    await stops(actor)
      .getByRole("button", { name: "Edit", exact: true })
      .click();
  }
  const draft = guest.getByRole("dialog", { name: "Edit activity" });
  await draft.getByLabel("Name the activity").fill("Late lunch");
  await page.getByLabel("Notes", { exact: true }).fill("Meet at the station");
  await page.getByRole("button", { name: "Save activity" }).click();
  await expect(stops(guest)).toContainText("Meet at the station");
  const save = draft.getByRole("button", { name: "Save activity" });
  const conflict = guest.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.url().includes("/activities/"),
  );
  await save.click();
  expect((await conflict).status()).toBe(409);
  await expect(draft.getByRole("alert")).toContainText("This stop changed");
  await expect(draft.getByLabel("Name the activity")).toHaveValue("Late lunch");
  await expect(
    draft.getByRole("region", { name: "Latest saved version" }),
  ).toContainText("Meet at the station");
  await draft.getByRole("button", { name: "Combine with my edits" }).click();
  await expect(draft.getByLabel("Notes")).toHaveValue("Meet at the station");
  await save.click();
  await expect(stops(page)).toContainText("Late lunch");
  await expect(stops(page)).toContainText("Meet at the station");
  await add(page, "Park");
  await expect(stops(guest)).toHaveCount(2);
  await guest.getByRole("button", { name: "Move activity 2 up" }).click();
  await expect(stops(page).first()).toContainText("Park");
  await stops(page).first().getByRole("button", { name: "Remove" }).click();
  await expect(stops(guest)).toHaveCount(1);
  expect((await read(page, path + "/days"))[0].activities).toMatchObject([
    { name: "Late lunch", notes: "Meet at the station" },
  ]);
});

test("the editor catches up after a dropped live connection", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  // Terminate one real browser connection, without intercepting API responses.
  await guest.addInitScript(() => {
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (String(url).endsWith("/live")) {
          this.addEventListener(
            "message",
            () => {
              document.body.dataset.connections = String(
                Number(document.body.dataset.connections ?? 0) + 1,
              );
              window.addEventListener("disconnect-trip", () => this.close(), {
                once: true,
              });
            },
            { once: true },
          );
        }
      }
    };
  });
  const path = await sharedTrip(page, guest);
  await expect(guest.locator("body")).toHaveAttribute("data-connections", "1");
  await guest.evaluate(() =>
    window.dispatchEvent(new Event("disconnect-trip")),
  );
  const [day] = await read(page, path + "/days");
  const response = await page.request.post(
    base + "/days/" + day.id + "/activities",
    { headers, data: { name: "Sunset walk" } },
  );
  expect(response.status()).toBe(201);
  await expect(guest.locator("body")).toHaveAttribute("data-connections", "2");
  await expect(stops(guest)).toContainText("Sunset walk");
});

test("an open draft stays on its original day and a date change avoids place detail lookups", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  const path = await sharedTrip(page, guest);
  const lookups: string[] = [];
  guest.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/v1" + path + "/places")
      lookups.push(req.url());
  });
  await guest.getByRole("button", { name: "Add activity" }).click();
  const draft = guest.getByRole("dialog", { name: "Add to your day" });
  await draft.getByLabel("Name the activity").fill("Breakfast on the 10th");
  const change = await page.request.patch(base + path, {
    headers,
    data: { start_date: "2030-04-11" },
  });
  expect(change.status()).toBe(200);
  await expect(draft.getByRole("alert")).toContainText("This day was removed");
  await expect(draft.getByLabel("Name the activity")).toHaveValue(
    "Breakfast on the 10th",
  );
  await expect(
    draft.getByRole("button", { name: "Add activity" }),
  ).toBeDisabled();
  expect(lookups).toHaveLength(0);
  await draft.getByRole("button", { name: "Close dialog" }).click();
  const refresh = guest.waitForResponse(
    (r) => r.url() === base + path + "/places",
  );
  const save = await page.request.post(base + path + "/places", {
    headers,
    data: { provider_place_id: "sensoji" },
  });
  expect(save.status()).toBe(201);
  expect((await (await refresh).json()).data[0].provider_place_id).toBe(
    "sensoji",
  );
  await add(page, "Tea");
  await expect(stops(guest)).toContainText("Tea");
  expect(lookups).toHaveLength(1);
});
