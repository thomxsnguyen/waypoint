import { expect, test } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Day } from "../lib/types";

async function setup(page: import("@playwright/test").Page) {
  await login(page);
  const { id } = await create(page, tokyo);
  const days = (): Promise<Day[]> => read(page, "/trips/" + id + "/days");
  const [day] = await days();
  for (const [name, start_time] of [
    ["Museum", "10:00"],
    ["Lunch", "12:00"],
    ["Dinner", "18:00"],
  ]) {
    const result = await page.request.post(
      base + "/days/" + day.id + "/activities",
      { headers, data: { name, start_time, duration_minutes: 60, notes: "" } },
    );
    expect(result.status()).toBe(201);
  }
  await page.goto("/trips/" + id + "/itinerary");
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const log = page
    .getByRole("region", { name: "Trip assistant" })
    .getByRole("log");
  async function ask(message: string) {
    const input = page.getByRole("textbox", { name: "Message Waypoint" });
    await input.fill(message);
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/assistant") && r.request().method() === "POST",
    );
    await input.press("Enter");
    return (await response).json();
  }
  return { days, ask, log };
}

test("named dinner timing requires approval, persists, and can be undone", async ({
  page,
}) => {
  const { days, ask, log } = await setup(page);
  const original = await days();
  const answer = await ask("Move dinner to 7.");
  expect(answer.data).toMatchObject({
    action: "edit",
    stop: 3,
    start: "19:00",
  });
  expect(await days()).toEqual(original);
  await log.getByRole("button", { name: "Apply change" }).click();
  await expect(log).toContainText("Saved to your itinerary.");
  const changed = await days();
  expect(changed[0].activities[2].start_time).toBe("19:00");
  expect(changed[0].activities.slice(0, 2)).toEqual(
    original[0].activities.slice(0, 2),
  );
  expect(changed.slice(1)).toEqual(original.slice(1));
  await log.getByRole("button", { name: "Undo timing edit" }).click();
  await expect
    .poll(async () => (await days())[0].activities[2].start_time)
    .toBe("18:00");
  await expect(log).toContainText("Previous timing restored.");
  await page.reload();
  await expect(page.getByText("Dinner", { exact: true }).first()).toBeVisible();
  expect((await days())[0].activities[2].start_time).toBe("18:00");
});

test("coffee is a new stop before lunch and persists after approval", async ({
  page,
}) => {
  const { days, ask, log } = await setup(page);
  const before = await days();
  const result = await ask("Add a coffee shop before lunch.");
  expect(result.data).toMatchObject({
    action: "plan",
    addition: true,
    visits: [{ name: "QA Coffee", minutes: 30 }],
  });
  const start = result.data.visits[0].start;
  expect(start <= "11:30").toBeTruthy();
  expect(await days()).toEqual(before);
  await log.getByRole("button", { name: "Add to itinerary" }).click();
  await expect(log).toContainText("I saved 1 stop");
  // Wait for both the days and places refresh before navigating away.
  await expect(
    page.getByRole("button", { name: "QA Coffee", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "QA Coffee", exact: true }),
  ).toBeVisible();
  const after = await days();
  expect(after.slice(1)).toEqual(before.slice(1));
  expect(after[0].activities).toHaveLength(4);
  // Inserting coffee before the museum advances existing positions and revisions.
  expect(after[0].activities.slice(1)).toEqual(
    before[0].activities.map((a) => ({
      ...a,
      position: a.position + 1,
      revision: a.revision + 1,
    })),
  );
  expect(after[0].activities[0]).toMatchObject({
    start_time: start,
    duration_minutes: 30,
  });
});

test("an intervening edit invalidates a stale coffee preview", async ({
  page,
}) => {
  const { days, ask, log } = await setup(page);
  const [first] = await days();
  await ask("Add coffee before lunch");
  const lunch = first.activities[1];
  const changed = await page.request.patch(base + "/activities/" + lunch.id, {
    headers,
    data: { revision: lunch.revision, start_time: "08:00" },
  });
  expect(changed.status()).toBe(200);
  const revised = await days();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/assistant-plan") && r.request().method() === "POST",
  );
  await log.getByRole("button", { name: "Add to itinerary" }).click();
  expect((await response).status()).toBe(409);
  await expect(log).toContainText("fresh preview");
  await expect(
    log.getByRole("button", { name: "Add to itinerary" }),
  ).toHaveCount(0);
  expect(await days()).toEqual(revised);
});

test("starting over clears this tab's brief and constraints only after confirmation", async ({
  page,
}) => {
  await page.goto("/plan");
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  await input.fill(
    "I want to visit Japan for a week in April with my girlfriend. Budget is $3,000. We love sushi and museums.",
  );
  await input.press("Enter");
  const amount = page.getByText(/\$3,000 USD in Organizer/);
  await expect(amount).toBeVisible();
  const reset = page.getByRole("button", { name: "Start over" });
  page.once("dialog", (d) => d.dismiss());
  await reset.click();
  await expect(amount).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await reset.click();
  const opening = page.getByRole("heading", {
    name: "Where would you like to go?",
  });
  await expect(opening).toBeVisible();
  await expect(reset).toHaveCount(0);
  await page.reload();
  await expect(opening).toBeVisible();
  await expect(input).toHaveValue("");
  await expect(amount).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => sessionStorage.getItem("waypoint.planner-conversation.v1") ?? "",
      ),
    )
    .not.toMatch(/Japan|sushi|3,000/);
});
