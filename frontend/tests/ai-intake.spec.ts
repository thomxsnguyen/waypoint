import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test";
import { base, create, headers, login, read } from "./fixtures/traveler";
import type { Day } from "../lib/types";

const planner = "**/api/v1/planner-chat";
const destination = "Where would you like to go?";
const Tokyo = {
  destination: "Tokyo",
  origin: "Los Angeles",
  start: "2027-04-10",
  end: "2027-04-14",
  days: 5,
  travelers: 1,
  companion: "Solo",
  timezone: "Asia/Tokyo",
};
const draftTrip = {
  action: "create",
  destination: "Tokyo",
  start_date: "2027-01-05",
  end_date: "2027-01-06",
  timezone: "Asia/Tokyo",
};

async function enter(page: Page, text: string) {
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  await input.fill(text);
  await input.press("Enter");
}

test("planner keeps a draft through a slow request, repeated Enter, error and reload", async ({
  page,
}) => {
  let calls = 0;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(planner, async (route) => {
    if (++calls === 1) {
      await gate;
      return route.fulfill({
        status: 503,
        json: { error: { message: "Planner unavailable. Try again." } },
      });
    }
    return route.fulfill({
      json: {
        data: {
          brief: { destination: "Tokyo" },
          question: "Where will you be traveling from for your trip to Tokyo?",
          ready: false,
        },
      },
    });
  });
  await page.goto("/plan");
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  const send = page.getByRole("button", { name: "Send message" });
  await input.fill(" ");
  await expect(send).toBeDisabled();
  await input.fill("x".repeat(800));
  await expect(input).toHaveValue("x".repeat(750));
  await input.fill("Tokyo");
  await input.press("Shift+Enter");
  await expect(input).toHaveValue("Tokyo\n");
  expect(calls).toBe(0);
  await input.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Preparing your next question")).toBeVisible();
  await expect(send).toBeDisabled();
  finish();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Planner unavailable. Try again.",
  );
  await expect(input).toHaveValue("Tokyo");
  expect(calls).toBe(1);
  await page.reload();
  await expect(input).toHaveValue("Tokyo");
  await send.click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    /traveling from.*Tokyo/,
  );
  await expect(page.getByRole("main").getByRole("alert")).toBeHidden();
  expect(calls).toBe(2);
});

test("B · undecided traveler keeps a stated budget and one week when switching destinations", async ({
  page,
}) => {
  const questions = [
    destination,
    destination,
    "Where will you be traveling from for your trip to Japan?",
    "Where will you be traveling from for your trip to Korea?",
    "Which city or region are you visiting? I need its local time zone.",
    "",
  ];
  const messages = [
    "I have $1,500 and a week off. Where should I go?",
    "somewhere cheap",
    "plan japan for me",
    "actually lets do korea instead",
    "From LA on 2027-04-10, solo",
    "Seoul, South Korea",
  ];
  const answers: Array<{
    message: string;
    brief: Record<string, unknown> | null;
  }> = [];
  const korea = {
    ...Tokyo,
    days: 7,
    end: "2027-04-16",
    destination: "Korea",
    timezone: "",
  };
  await page.route(planner, (route) => {
    const i = answers.push(route.request().postDataJSON()) - 1;
    const brief = [
      { destination: "", days: 7 },
      { destination: "", days: 7 },
      { destination: "Japan", days: 7 },
      { destination: "Korea", days: 7 },
      korea,
      { ...korea, destination: "Seoul", timezone: "Asia/Seoul" },
    ][i];
    return route.fulfill({
      json: { data: { brief, question: questions[i], ready: !questions[i] } },
    });
  });
  await page.goto("/plan");
  const plan = page.getByRole("button", { name: /Plan My Trip/ });
  for (const [index, message] of messages.entries()) {
    await enter(page, message);
    await expect.poll(() => answers.length).toBe(index + 1);
    const title =
      questions[index] === destination
        ? "Which trip sounds like you?"
        : questions[index] || /Ready to build/;
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(title);
    if (index < messages.length - 1) await expect(plan).toBeHidden();
  }
  expect(answers.map((a) => a.message)).toEqual(messages);
  expect
    .soft(answers[2].brief)
    .toMatchObject({ days: 7, destination: "Japan" });
  expect(answers[3].brief).toMatchObject({ days: 7, destination: "Japan" });
  expect(answers[5].brief).toMatchObject(korea);
  await expect(plan).toBeVisible();
  await expect(
    page.getByText(
      /Los Angeles to Seoul.*2027-04-10 through 2027-04-16.*7 days/,
    ),
  ).toBeVisible();
  const preferences = page.getByLabel(/Budget, interests/);
  await page.getByText("Travel preferences (optional)").click();
  await expect.soft(preferences).toHaveValue(/\$1,500/);
  await preferences.fill("$1,500. Nothing before 10am.");
  await page.reload();
  await page.getByText("Travel preferences (optional)").click();
  await expect(preferences).toHaveValue("$1,500. Nothing before 10am.");
});

test("A · Tokyo review cannot proceed if storage is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("waypoint."))
        throw new DOMException("No storage", "QuotaExceededError");
      save.call(this, key, value);
    };
  });
  let submitted;
  await page.route(planner, (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({
      json: { data: { brief: Tokyo, ready: true, question: "" } },
    });
  });
  await page.goto("/plan");
  await enter(
    page,
    "I want to go to Tokyo for 5 days. Plan everything for me.",
  );
  await expect(page.getByText(/5 days.*1 · Solo/)).toBeVisible();
  expect
    .soft(submitted)
    .toMatchObject({ brief: { destination: "Tokyo", timezone: "Asia/Tokyo" } });
  await page.getByRole("button", { name: /Plan My Trip/ }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    /Enable browser storage/,
  );
  await expect(page).toHaveURL(/\/plan$/);
});

test("guest assistant gives export help and directs planning to sign in", async ({
  page,
}) => {
  await page.goto("/terms");
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const panel = page.getByRole("region", { name: "Waypoint help" });
  await enter(page, "How do I export?");
  await expect(panel.getByRole("log")).toContainText(/Export itinerary/);
  await enter(page, "can u just do everything");
  await expect(panel.getByRole("log")).toContainText("sign in to plan");
  await expect(
    panel.getByRole("link", { name: /Open My trips/ }),
  ).toHaveAttribute("href", "/trips");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("dashboard assistant retries an existing trip and reads its empty schedule", async ({
  page,
}) => {
  await login(page);
  await create(page, {
    name: "Morning in Tokyo",
    destination: draftTrip.destination,
    start_date: draftTrip.start_date,
    end_date: draftTrip.end_date,
    timezone: draftTrip.timezone,
  });
  await page.goto("/trips");
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  await page.route("**/api/v1/trips/*/days", (r) =>
    r.fulfill({
      status: 503,
      json: { error: { message: "Couldn’t load your days." } },
    }),
  );
  await page
    .getByRole("region", { name: "Waypoint help" })
    .getByRole("button", { name: "Morning in Tokyo" })
    .click();
  const panel = page.getByRole("region", { name: "Trip assistant" });
  await expect(panel.getByRole("status")).toHaveText(
    "Couldn’t load your days.",
  );
  await page.unroute("**/api/v1/trips/*/days");
  await panel.getByRole("button", { name: "Retry" }).click();
  await panel.getByRole("button", { name: "Show my schedule" }).click();
  await expect(panel.getByRole("log")).toContainText(
    "There are no stops scheduled",
  );
  await panel.getByRole("button", { name: "Close assistant" }).click();
  await expect(panel).toBeHidden();
});

test("dashboard assistant waits for approval, resumes only missing days, persists each saved stop once", async ({
  page,
}) => {
  let creates = 0;
  const days: string[] = [];
  const conversations: string[][] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v1/trips")) creates++;
  });
  await page.route("**/api/v1/trip-chat", (r) => {
    conversations.push(r.request().postDataJSON().messages);
    return r.fulfill({
      json: {
        data:
          conversations.length === 1
            ? { ...draftTrip, start_date: "2027-01-04" }
            : draftTrip,
      },
    });
  });
  await page.route("**/api/v1/trips/*/days/*/assistant", (r) => {
    days.push(r.request().url());
    if (days.length === 2)
      return r.fulfill({
        status: 503,
        json: { error: { message: "Second day unavailable." } },
      });
    const place =
      days.length === 1
        ? { name: "Tokyo National Museum", provider_place_id: "tokyo-museum" }
        : { name: "Sensō-ji", provider_place_id: "sensoji" };
    return r.fulfill({
      json: { data: { visits: [{ ...place, start: "10:00", minutes: 45 }] } },
    });
  });
  await login(page);
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const panel = page.getByRole("region", { name: "Waypoint help" });
  await enter(page, "plan japan for me");
  await expect(
    panel.getByText(/Proposed trip to Tokyo for 2027-01-04/),
  ).toBeVisible();
  await enter(page, "actually start on Jan 5 instead");
  await expect(
    panel.getByText(/Proposed trip to Tokyo for 2027-01-05/),
  ).toBeVisible();
  expect(conversations[1]).toEqual([
    "plan japan for me",
    expect.stringContaining("2027-01-04"),
    "actually start on Jan 5 instead",
  ]);
  expect(creates).toBe(0);
  await panel.getByRole("button", { name: "Create trip and plan" }).click();
  await expect(panel.getByText("Second day unavailable.")).toBeVisible();
  await expect(panel.getByText(/Tokyo National Museum/)).toHaveCount(1);
  expect(creates).toBe(1);
  const resume = panel.getByRole("button", { name: "Continue planning" });
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(panel.getByText(/Sensō-ji/)).toBeVisible();
  await expect(resume).toBeHidden();
  expect(creates).toBe(1);
  expect(days).toEqual([days[0], days[1], days[1]]);
  expect(days[0]).not.toBe(days[1]);
  const open = panel.getByRole("link", { name: /Open Tokyo trip/ });
  const tripID = (await open.getAttribute("href"))!.split("/")[2];
  const counts = async () =>
    (await read(page, "/trips/" + tripID + "/days")).map(
      (day: Day) => day.activities.length,
    );
  expect(await counts()).toEqual([0, 0]);
  const save = panel.getByRole("button", { name: "Save day to itinerary" });
  await save.first().click();
  await expect(panel.getByRole("button", { name: "Day saved" })).toBeDisabled();
  expect(await counts()).toEqual([1, 0]);
  await save.click();
  await expect(panel.getByRole("button", { name: "Day saved" })).toHaveCount(2);
  await open.click();
  await expect(page).toHaveURL(/\/itinerary$/);
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toContainText("Tokyo National Museum");
  expect(await counts()).toEqual([1, 1]);
  expect(creates).toBe(1);
});

test("day assistant guides unsupported changes without inventing a replacement or mutating the wrong day", async ({
  page,
}) => {
  await login(page);
  const { id } = await create(page, {
    name: "Test weekend",
    destination: "Tokyo",
    start_date: "2027-04-10",
    end_date: "2027-04-14",
    timezone: "Asia/Tokyo",
  });
  const days = (): Promise<Day[]> => read(page, "/trips/" + id + "/days");
  const [first] = await days();
  const seed = await page.request.post(
    base + "/days/" + first.id + "/activities",
    {
      headers,
      data: {
        name: "Garden visit",
        start_time: "09:00",
        duration_minutes: 45,
        notes: "",
      },
    },
  );
  expect(seed.status()).toBe(201);
  const schedule = await days();
  await page.goto("/trips/" + id + "/itinerary");
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  const log = page
    .getByRole("region", { name: "Trip assistant" })
    .getByRole("log");
  for (const [prompt, reply] of [
    ["remove that", "choose Remove"],
    ["move it to tomorrow", "Itinerary day"],
    ["make day 3 less packed", "select Day 3"],
    ["nvm undo that", "Undo timing edit"],
  ]) {
    const answer = page.waitForResponse(
      (r) => r.url().endsWith("/assistant") && r.request().method() === "POST",
    );
    await enter(page, prompt);
    expect((await answer).status()).toBe(200);
    await expect(log).toContainText(reply);
    await expect(
      log.getByRole("button", {
        name: /Apply change|Save day|Add to itinerary/,
      }),
    ).toHaveCount(0);
    expect(await days()).toEqual(schedule);
  }
  await enter(page, "yes");
  await expect(log).toContainText("no proposed change");
  expect(await days()).toEqual(schedule);
  await enter(page, "Move the first stop to 11:30 am");
  await expect(log).toContainText("09:00 → 11:30");
  await expect(log).not.toContainText("This would replace");
  expect(await days()).toEqual(schedule);
  const patch = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" &&
      r.url().endsWith("/activities/" + schedule[0].activities[0].id),
  );
  await log.getByRole("button", { name: "Apply change" }).click();
  expect((await patch).ok()).toBeTruthy();
  schedule[0].activities[0].start_time = "11:30";
  schedule[0].activities[0].revision++;
  schedule[0].revision++;
  expect(await days()).toEqual(schedule);
});
