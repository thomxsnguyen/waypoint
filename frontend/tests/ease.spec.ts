import { expect, test, type Page } from "./fixtures/test";
import { base, create, login, read } from "./fixtures/traveler";
import type { Day, Organizer } from "../lib/types";
import {
  destinationInRequest,
  featuredNames,
} from "../lib/destination-spelling";

import { budgetMention, plannedUSD } from "../app/plan/choices";

test("each test traveler retains the public 15-turn intake allowance", async ({
  request,
}) => {
  for (let turn = 1; turn <= 16; turn++) {
    const reply = await request.post(base + "/planner-chat", {
      data: { message: "Where should I go?", today: "2030-04-01" },
    });
    expect(reply.status(), "turn " + turn).toBe(turn <= 15 ? 200 : 429);
  }
});

test("only an explicit USD total seeds the budget", () => {
  expect(plannedUSD("Trip budget $1,250.30. Take it easy.")).toBe(125030);
  expect(plannedUSD("Trip budget €500")).toBeUndefined();
  for (const rate of [
    "Budget is $100 a day",
    "Budget $200 per person",
    "Budget $200/night",
    "I have $450 CAD",
    "Daily budget $400",
  ]) {
    expect(budgetMention(rate)).toBeUndefined();
  }
});

test("regional qualifiers stay with the chosen destination", () => {
  expect(
    destinationInRequest(
      "Paris, Texas for a week in April with my partner",
      featuredNames,
    ),
  ).toBe("Paris, Texas");
  expect(
    destinationInRequest(
      "Idk what to do in Paris just plan it.",
      featuredNames,
    ),
  ).toBe("Paris");
  expect(
    destinationInRequest(
      "Things to do in Paris, Texas for a week",
      featuredNames,
    ),
  ).toBe("Paris, Texas");
  expect(destinationInRequest("Paris, TX", featuredNames)).toBe("Paris, TX");
  expect(destinationInRequest("Paris, for 3 days", featuredNames)).toBe(
    "Paris",
  );
});

async function requestTrip(page: Page, sentence: string) {
  await page.goto("/plan");
  const input = page.getByRole("textbox", { name: "Message Waypoint" });
  await input.fill(sentence);
  await input.press("Enter");
}

test("one request, an adjusted date and a booking carry into the same planned trip", async ({
  page,
}) => {
  await requestTrip(
    page,
    "I want to visit Japan for a week in April with my girlfriend. Budget is $3,000. We love sushi and museums.",
  );
  const suggested = page.getByLabel("Suggested start");
  await expect(suggested).toHaveValue(/^\d{4}-04-\d\d$/);
  await suggested.fill("2031-04-03");
  await expect(
    page.getByText(/Japan .*2031-04-03 through 2031-04-09.*2 · Partner/),
  ).toBeVisible();
  await expect(page.getByText(/\$3,000 USD in Organizer/)).toBeVisible();
  await page.getByRole("button", { name: "Add bookings first" }).click();
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await expect(page).toHaveURL(/\/trips\/[^/]+\/organizer\?planning=1$/);
  const path = new URL(page.url()).pathname.replace(/\/organizer$/, "");
  await page
    .getByRole("button", { name: "Add reservation", exact: true })
    .click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Type").selectOption("Restaurant");
  await form.getByLabel("Reservation name").fill("Lunch in Tokyo");
  await form.getByLabel("Date", { exact: true }).fill("2031-04-03");
  await form.getByText("Start and end times").click();
  await form.getByLabel("Start time", { exact: true }).fill("10:00");
  await form.getByLabel("End time", { exact: true }).fill("11:30");
  await form.getByRole("button", { name: "Save reservation" }).click();
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: "Plan open days" }).click();
  await expect(page).toHaveURL(path + "/itinerary", { timeout: 30000 });
  await expect(
    page.getByRole("region", { name: "Day reservations" }),
  ).toContainText("Lunch in Tokyo");
  const organizer: Organizer = await read(page, path + "/organizer");
  expect((await read(page, path)).description).toContain(
    "We love sushi and museums",
  );
  expect(organizer.budget).toBe(300000);
  expect(organizer.reservations).toHaveLength(1);
  const days: Day[] = await read(page, path + "/days");
  expect(days).toHaveLength(7);
  expect(days.every((day) => day.activities.length > 0)).toBeTruthy();
  expect(days[0].activities.map((a) => a.start_time)).toEqual([
    "09:00",
    "11:45",
  ]);
});

test("undecided travelers can choose an idea, skip origin and keep the week and budget", async ({
  page,
}) => {
  await requestTrip(page, "I have $1,500 and a week off. Where should I go?");
  await expect(
    page.getByRole("heading", { name: "Which trip sounds like you?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Mexico City/ }).click();
  await page.getByRole("button", { name: "Skip this question" }).click();
  await expect(page.getByRole("button", { name: "Tomorrow" })).toBeVisible();
  await page.getByRole("button", { name: "Use suggested details" }).click();
  await expect(page.getByText(/Mexico City .*7 days.*1 · Solo/)).toBeVisible();
  await expect(page.getByText(/\$1,500 USD in Organizer/)).toBeVisible();
  await expect(page.getByText("undefined", { exact: false })).toHaveCount(0);
});

test("a group request with the duration before the city needs no model or repeated questions", async ({
  page,
}) => {
  await requestTrip(page, "Plan a 4-day Las Vegas trip for 6 friends.");
  await page.getByRole("button", { name: "Use suggested details" }).click();
  await expect(page.getByText(/Las Vegas .*4 days.*6 · Friends/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Plan My Trip/ }),
  ).toBeVisible();
});

test("phone day switcher adds a search result directly to the selected day", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  await login(page, path + "/itinerary");
  const nav = page.getByRole("navigation", { name: "Browse itinerary days" });
  await nav.getByRole("button", { name: "Next day" }).click();
  await expect(nav).toContainText("Day 2 of 5");
  await page.getByRole("searchbox", { name: "Search places" }).fill("Museum");
  const card = page
    .getByRole("article")
    .filter({ hasText: "Tokyo National Museum" });
  await card.getByRole("button", { name: /Add to Day 2/ }).click();
  await expect(card.getByRole("button", { name: /On Day 2/ })).toBeDisabled();
  await expect(nav).toBeInViewport();
  await nav.getByRole("button", { name: "Previous day" }).click();
  await expect(nav).toContainText("Day 1 of 5");
  const days: Day[] = await read(page, path + "/days");
  expect(days.map((day) => day.activities.length)).toEqual([0, 1, 0, 0, 0]);
  expect(days[1].activities[0]).toMatchObject({ duration_minutes: 60 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
