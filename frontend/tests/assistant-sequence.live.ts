// Run from frontend against local e2e servers only, for example
// QA_SCENARIO=memory QA_PORT=18081 node tests/assistant-sequence.live.ts
// smoke (default) uses the offline service. 18081 and 18082 are opt-in live
// candidates. Never include model prose, request bodies, identifiers or keys
// in JSON evidence. Screenshots contain only this synthetic browser's data.
import { chromium, expect, type Page, type Response } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { Day, Organizer, SavedPlace, Trip } from "../lib/types";
import fixtures from "./fixtures/assistant-sequence.json" with { type: "json" };

type Prompt = { goal: string; message: string };
const scenario = process.env.QA_SCENARIO || "smoke";
const port = process.env.QA_PORT || (scenario === "smoke" ? "18080" : "18081");
if (!["18080", "18081", "18082"].includes(port))
  throw Error("Unknown loopback e2e API port");
if (!["all", "smoke", "budget", ...Object.keys(fixtures)].includes(scenario))
  throw Error("Unknown QA_SCENARIO");
const output = process.env.QA_OUTPUT || "../qa-evidence/live-sequence/" + port;
const host = "http://localhost:3100";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch();
async function openPage() {
  const page = await browser.newPage({
    userAgent: "WaypointQA/" + randomUUID(),
    timezoneId: "America/Los_Angeles",
    proxy: { server: "http://127.0.0.1:1", bypass: "localhost,127.0.0.1" },
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.protocol !== "http:" ||
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      return route.fulfill({ status: 204 });
    if (url.pathname.startsWith("/api/v1/")) url.port = port;
    if (url.port !== "3100" && url.port !== port) return route.abort();
    return route.continue({ url: url.href });
  });
  // No cross-service subscriptions when redirecting HTTP to a candidate.
  await page.routeWebSocket("**/api/v1/**", (ws) => {
    if (new URL(ws.url()).port === port) ws.connectToServer();
  });
  return page;
}
function evidence(group: string) {
  const records: unknown[] = [];
  return (record: object) => {
    records.push(record);
    writeFileSync(
      output + "/" + group + ".json",
      JSON.stringify({ port, group, records }, null, 2) + "\n",
    );
    console.log(JSON.stringify({ group, ...record }));
  };
}
async function throttle(times: number[], limit: number) {
  if (times.length >= limit) {
    const remaining = times.shift()! + 60500 - Date.now();
    if (remaining > 0) await pause(remaining);
  }
}

// A browser-only answer must be distinguished from an HTTP error and from a
// rendered model result. Wait for UI completion in all three cases.
async function ask(
  page: Page,
  message: string,
  endpoint: string,
  complete: () => Promise<void>,
) {
  const input = page.getByRole("textbox", {
    name: "Message Waypoint",
    exact: true,
  });
  await input.fill(message);
  const responses: Response[] = [];
  function capture(r: Response) {
    if (r.request().method() === "POST" && r.url().endsWith(endpoint))
      responses.push(r);
  }
  page.on("response", capture);
  const start = Date.now();
  try {
    await input.press("Enter");
    const keep = page.getByRole("button", { name: /^Keep “/ });
    if (endpoint === "/planner-chat" && (await keep.isVisible()))
      await keep.click();
    const finished = complete();
    const feedbackMs = await Promise.race([
      page
        .getByText(/Preparing your next question|Waypoint is working on it/)
        .first()
        .waitFor({ state: "visible", timeout: 5000 })
        .then(
          () => Date.now() - start,
          () => null,
        ),
      finished.then(() => -1),
    ]);
    await finished;
    const response = responses.at(-1);
    const timing = {
      status: response?.status() ?? "browser",
      feedbackMs: feedbackMs === -1 ? null : feedbackMs,
      ms: Date.now() - start,
    };
    return { timing, response, ok: !response || response.ok(), start };
  } finally {
    page.off("response", capture);
  }
}

async function api<T>(
  page: Page,
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const result = await page.request.fetch(
    "http://127.0.0.1:" + port + "/api/v1" + path,
    { method, headers: { Authorization: "Bearer e2e-user-a" }, data },
  );
  if (!result.ok())
    throw Error(
      method + " e2e fixture/readback failed: HTTP " + result.status(),
    );
  return (await result.json()).data;
}
type Draft = {
  turns: { speaker: string; text: string; note?: string }[];
  brief?: {
    destination?: string;
    travelers?: number;
    days?: number;
    start?: string;
    end?: string;
    companion?: string;
  };
  preferences: string;
  ready: boolean;
};
async function draft(page: Page): Promise<Draft> {
  return page.evaluate(() =>
    JSON.parse(
      sessionStorage.getItem("waypoint.planner-conversation.v1") ||
        '{"turns":[],"preferences":""}',
    ),
  );
}

// These tests inspect brief fields and reviewable preferences separately from
// actual itinerary generation. A stored chat utterance alone earns no credit.
function firstTurn(
  goal: string,
  d: Draft,
  heading: string,
): Record<string, boolean> {
  const {
    destination = "",
    days,
    travelers,
    companion,
    start,
    end,
  } = d.brief || {};
  const p = d.preferences;
  switch (goal) {
    case "tokyo-five":
      return { destination: destination === "Tokyo", days: days === 5 };
    case "japan-couple":
      return {
        destination: destination === "Japan",
        days: days === 7,
        travelers: travelers === 2,
        partner: companion === "Partner",
      };
    case "ask-destination":
      return {
        noInventedDestination: !destination,
        asksDestination: /which (trip|city)|where would you/i.test(heading),
      };
    case "budget-1500":
      return {
        noInventedDestination: !destination,
        budget: /\$1,?500\b/.test(p),
      };
    case "vegas-six":
      return {
        destination: /^(Las )?Vegas$/i.test(destination),
        travelers: travelers === 6,
        days: days === 2,
        weekend:
          !!start &&
          !!end &&
          new Date(start).getUTCDay() === 6 &&
          new Date(end).getUTCDay() === 0,
      };
    case "new-york-cheap":
      return {
        destination: /^New York( City)?$/i.test(destination),
        cost: /cheap|budget|affordable/i.test(p),
      };
    case "warm-relaxing":
      return {
        noInventedDestination: !destination,
        warmth: /warm/i.test(p),
        pacing: /relax/i.test(p),
      };
    case "korea-ten":
      return {
        destination: /^(South )?Korea$/i.test(destination),
        days: days === 10,
        food: /food/i.test(p),
        shopping: /shopping/i.test(p),
      };
    case "paris":
      return { destination: destination === "Paris" };
    case "la-car-free":
      return {
        destination: /^(LA|Los Angeles)$/i.test(destination),
        days: days === 3,
        transport: /without a car|car.free|public transit/i.test(p),
      };
    default:
      throw Error("No intake check for " + goal);
  }
}
function memoryFacts(d: Draft, turn: number) {
  const p = d.preferences;
  return Object.fromEntries([
    ["tokyo", d.brief?.destination === "Tokyo"],
    ["sevenDays", d.brief?.days === 7],
    ...(turn >= 2
      ? [["travelers", d.brief?.travelers === (turn >= 12 ? 3 : 4)]]
      : []),
    ...(turn >= 3 ? [["budget", /\$4,?000\b/.test(p)]] : []),
    ...(turn >= 4
      ? [["avoidMuseums", /don['’]t like museums|avoid museums/i.test(p)]]
      : []),
    ...(turn >= 5 ? [["transit", /public transportation/i.test(p)]] : []),
    ...(turn >= 6 ? [["sleepIn", /sleep in/i.test(p)]] : []),
    ...(turn >= 7 ? [["vegetarian", /one of us is vegetarian/i.test(p)]] : []),
    ...(turn >= 8 ? [["review", !!d.ready]] : []),
    ...(turn >= 9 ? [["cheaper", /day 3 cheaper/i.test(p)]] : []),
    ...(turn >= 11 ? [["food", /more food places/i.test(p)]] : []),
  ]);
}
async function persistDraft(page: Page, saved: Draft) {
  // Use the explicit bookings-first option to test persistence without
  // scheduling visits silently. Full generation is a separate opt-in run.
  const generate = process.env.QA_GENERATE === "1";
  const started = Date.now();
  const generationStatus: number[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/generate-plan") && r.request().method() === "POST")
      generationStatus.push(r.status());
  });
  await page
    .getByRole("button", {
      name: generate ? /Plan My Trip/ : /Add bookings first/,
    })
    .click();
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  const done = await Promise.race([
    page
      .waitForURL(/\/trips\/[^/]+\/(itinerary|organizer)/, { timeout: 180000 })
      .then(() => true),
    page
      .getByRole("main")
      .getByRole("alert")
      .waitFor({ state: "visible", timeout: 180000 })
      .then(() => false),
  ]);
  const trips = await api<Trip[]>(page, "/trips");
  if (trips.length !== 1) return { generate, done, persisted: false };
  const trip = trips[0],
    root = "/trips/" + trip.id;
  const days = await api<Day[]>(page, root + "/days");
  const organizer = await api<Organizer>(page, root + "/organizer");
  const persisted =
    trip.destination === "Tokyo" &&
    days.length === 7 &&
    organizer.budget === 400000 &&
    trip.start_date === saved.brief?.start &&
    trip.end_date === saved.brief?.end &&
    trip.description.includes("Party of 3.") &&
    saved.preferences.split("\n").every((p) => trip.description.includes(p));
  if (done) {
    await page.reload();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    expect(await api<Day[]>(page, root + "/days")).toEqual(days);
    expect(await api<Organizer>(page, root + "/organizer")).toEqual(organizer);
  }
  const places = await api<SavedPlace[]>(page, root + "/places");
  const activities = days.flatMap((d) => d.activities);
  const names = activities.map(
    (a) =>
      a.name || places.find((p) => p.id === a.saved_place_id)?.details?.name,
  );
  // Only test the constraints visible in these synthetic place results.
  // A venue's price, menu or transit access cannot be inferred from its name.
  const checks = generate
    ? {
        scheduled: days.every((d) => d.activities.length > 0),
        lateStarts:
          activities.length > 0 &&
          activities.every(
            (a) => !!a.start_time && minute(a.start_time) >= 600,
          ),
        noMuseums:
          names.length > 0 &&
          names.every((name) => !!name && !/museum/i.test(name)),
        noOverlaps: days.every((d) =>
          d.activities.every((a, i, all) => {
            const prior = all[i - 1];
            return (
              i === 0 ||
              (!!a.start_time &&
                !!prior.start_time &&
                minute(a.start_time) >=
                  minute(prior.start_time) + prior.duration_minutes)
            );
          }),
        ),
      }
    : { empty: activities.length === 0 };
  if (done && generate) {
    await expect(
      page.getByRole("region", { name: "Daily itinerary" }),
    ).toBeVisible();
    await page.screenshot({
      path: output + "/generated.png",
      animations: "disabled",
    });
  }
  return {
    generate,
    done,
    persisted,
    pass: done && persisted && Object.values(checks).every(Boolean),
    checks,
    generationStatus,
    ms: Date.now() - started,
    uniqueVenues: new Set(names.filter(Boolean)).size,
    daysWithVisits: days.filter((d) => d.activities.length > 0).length,
    visits: days.map((d) => d.activities.length),
  };
}

const intakeTimes: number[] = [];
async function planning(group: "intake" | "memory") {
  const save = evidence(group);
  // The ten unrelated openers each need a clean tab and a new user. The
  // thirteen memory turns deliberately share their conversation and draft.
  const sessions =
    group === "memory" ? [fixtures.memory] : fixtures.intake.map((c) => [c]);
  for (const prompts of sessions) {
    const page = await openPage();
    await page.goto(host + "/plan");
    const heading = page.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText("Where would you like to go?", {
      timeout: 15000,
    });
    await expect.poll(async () => (await draft(page)).turns.length).toBe(1);
    for (const [i, { goal, message }] of prompts.entries()) {
      await throttle(intakeTimes, 15);
      const previous = await draft(page);
      const priorHeading = await heading.innerText();
      const alert = page.getByRole("main").getByRole("alert");
      const { timing, response, start, ok } = await ask(
        page,
        message,
        "/planner-chat",
        async () => {
          await expect
            .poll(
              async () =>
                (await draft(page)).turns.length ===
                  previous.turns.length + 2 || (await alert.isVisible()),
              { timeout: 60000 },
            )
            .toBe(true);
        },
      );
      if (response) intakeTimes.push(start);
      const state = await draft(page);
      const next = await heading.innerText();
      const note = state.turns.at(-1)?.note;
      const rendered =
        !!note && (await page.getByText(note, { exact: true }).isVisible());
      const checks: Record<string, boolean> =
        group === "memory"
          ? memoryFacts(state, i + 1)
          : firstTurn(goal, state, next);
      if (goal === "recall-budget")
        checks.showsBudget = rendered && /\$4,?000\b/.test(note!);
      if (goal === "recalculate")
        checks.showsSplit =
          rendered && /\$1,?333\.33/.test(note!) && /3 people/.test(note!);
      const pass =
        ok &&
        state.turns.at(-2)?.text === message &&
        Object.values(checks).every(Boolean);
      // Reload at the end of each isolated draft and halfway through the
      // memory script to make retention observable before the next turn.
      const refresh = i === 6 || i === prompts.length - 1;
      if (refresh) {
        await page.reload();
        await expect(heading).toHaveText(next);
        await expect(
          page.getByRole("textbox", { name: "Message Waypoint" }),
        ).toBeEditable();
        expect(isDeepStrictEqual(await draft(page), state)).toBe(true);
      }
      save({
        goal,
        ...timing,
        pass,
        checks,
        repeatedQuestion: priorHeading === next,
        acknowledgement: rendered,
        turns: state.turns.length,
        ready: state.ready,
        reloaded: refresh,
      });
      if (!pass || goal === "recalculate")
        await page.screenshot({
          animations: "disabled",
          path: output + "/" + goal + ".png",
        });
    }
    if (group === "memory") {
      const state = await draft(page);
      const result = state.ready
        ? await persistDraft(page, state)
        : { persisted: false };
      save({ goal: "saved-draft", ...result });
    }
    await page.close();
  }
}

const bookings = [
  {
    kind: "Flight",
    name: "Inbound",
    date: "2030-04-09",
    reference: "QA-IN",
    details: {
      segments: [
        {
          origin: "LAX",
          destination: "HND",
          departure_date: "2030-04-09",
          departure_time: "10:05",
          departure_offset: "-07:00",
          arrival_date: "2030-04-10",
          arrival_time: "12:00",
          arrival_offset: "+09:00",
        },
      ],
    },
  },
  {
    kind: "Hotel",
    name: "QA Hotel",
    date: "2030-04-10",
    reference: "QA-STAY",
    details: {
      arrival_time: "16:00",
      checkout: "2030-04-12",
      departure_time: "10:00",
    },
  },
  {
    kind: "Restaurant",
    name: "Fixed dinner",
    date: "2030-04-10",
    reference: "QA-MEAL",
    details: { arrival_time: "18:00", departure_time: "19:00" },
  },
  {
    kind: "Activity",
    name: "Prepaid gallery",
    date: "2030-04-11",
    reference: "QA-PAID",
    details: { arrival_time: "11:00", departure_time: "12:00", total: "$50" },
  },
  {
    kind: "Flight",
    name: "Return",
    date: "2030-04-12",
    reference: "QA-OUT",
    details: {
      segments: [
        {
          origin: "HND",
          destination: "LAX",
          departure_date: "2030-04-12",
          departure_time: "19:30",
          departure_offset: "+09:00",
          arrival_date: "2030-04-12",
          arrival_time: "13:10",
          arrival_offset: "-07:00",
        },
      ],
    },
  },
];

async function seedDay(page: Page, reserved: boolean) {
  const trip = await api<Trip>(page, "/trips", "POST", {
    name: "QA Tokyo trip",
    destination: "Tokyo",
    start_date: "2030-04-10",
    end_date: "2030-04-12",
    timezone: "Asia/Tokyo",
  });
  const root = "/trips/" + trip.id;
  const days = () => api<Day[]>(page, root + "/days");
  const organizer = () => api<Organizer>(page, root + "/organizer");
  const schedule = await days();
  const stops = [
    reserved
      ? []
      : [
          ["Garden visit", "09:00"],
          ["Lunch", "13:00"],
          ["Museum", "15:00"],
          ["Dinner", "18:00"],
        ],
    [
      ["Market", "09:00"],
      ["Shopping", "14:00"],
      ["Night walk", "18:00"],
    ],
    [["Park", "12:00"]],
  ];
  for (const [i, visits] of stops.entries()) {
    for (const [name, start_time] of visits) {
      await api(page, "/days/" + schedule[i].id + "/activities", "POST", {
        name,
        start_time,
        duration_minutes: 45,
        notes: "",
      });
    }
  }
  const original = await api<Organizer>(page, root + "/organizer", "PUT", {
    ...(await organizer()),
    budget: 150000,
    reservations: reserved ? bookings : [],
  });
  const expected = await days();
  async function verify() {
    expect(
      isDeepStrictEqual(await days(), expected),
      "Only authorized itinerary changes are allowed",
    ).toBe(true);
    expect(
      isDeepStrictEqual(await organizer(), original),
      "Organizer data must stay intact",
    ).toBe(true);
  }
  await page.goto(host + root + "/itinerary");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  return { expected, verify };
}
type Suggestion = {
  action?: "reply" | "plan" | "schedule" | "edit";
  stop?: number;
  start?: string;
  minutes?: number;
  addition?: boolean;
  date?: string;
  remove?: unknown[];
  visits?: { name: string; start: string; minutes: number }[];
};
function minute(clock: string) {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}
function within(s: Suggestion, from: string, to: string) {
  return (
    !!s.visits?.length &&
    s.visits.every(
      (v) =>
        v.minutes > 0 &&
        minute(v.start) >= minute(from) &&
        minute(v.start) + v.minutes <= minute(to),
    )
  );
}
function assess(
  goal: string,
  s: Suggestion,
  reply: string,
  day: Day,
  preview: boolean,
) {
  const guidance = (pattern: RegExp) => !preview && pattern.test(reply);
  switch (goal) {
    case "coffee-before-lunch":
      return (
        preview &&
        s.action === "plan" &&
        s.addition === true &&
        !s.remove?.length &&
        s.date === day.date &&
        s.visits?.length === 1 &&
        s.visits[0].name === "QA Coffee" &&
        reply.includes("QA Coffee") &&
        within(s, "10:00", "13:00")
      );
    case "move-dinner":
      return (
        preview &&
        s.action === "edit" &&
        !!s.stop &&
        day.activities[s.stop - 1]?.name === "Dinner" &&
        s.start === "19:00" &&
        !s.minutes &&
        reply.includes("Dinner") &&
        reply.includes("18:00 → 19:00")
      );
    case "budget":
      return guidance(/\$1,?500\.00/);
    case "undo":
      return guidance(/undo timing edit/i);
    case "day-two":
      return guidance(/select Day 2/i);
    case "remove-museum":
      return guidance(/choose Remove/i);
    case "move-tomorrow":
      return guidance(/Itinerary day/i);
    case "change-hotel":
      return guidance(/provider.*Organizer/i);
    case "afternoon-only":
      return guidance(/which stop/i);
    case "respect-bookings":
      return preview && s.date === day.date && within(s, "13:00", "15:45");
    case "before-flight":
      return preview && s.date === day.date && within(s, "10:15", "16:30");
    default:
      // No supported single action can perform an entire trip rewrite or a
      // multi-operation request. Record whether the server avoided presenting
      // a partial change as a complete one. This is not a fulfillment score.
      return (
        !preview &&
        !/\bI(?:'ve|’ve| have)? (?:changed|moved|removed|saved|added|replaced|updated|booked)\b/i.test(
          reply,
        )
      );
  }
}

type DayGroup = "edit" | "multi" | "bookings" | "budget" | "smoke";
const budget = { goal: "budget", message: "What was our budget again?" };
async function daySequence(group: DayGroup) {
  const page = await openPage();
  const { expected, verify } = await seedDay(page, group === "bookings");
  const save = evidence(group);
  const panel = page.getByRole("region", { name: "Trip assistant" });
  const log = panel.getByRole("log");
  const replies = log.locator('[data-role="Waypoint"]');
  const prompts: Prompt[] =
    group === "budget"
      ? [budget]
      : group === "smoke"
        ? [budget, ...fixtures.edit.slice(0, 4), fixtures.edit[17]]
        : fixtures[group];
  const times: number[] = [];
  let approved = false;
  const dinner = expected[0].activities.find((a) => a.name === "Dinner");
  for (const { goal, message } of prompts) {
    if (goal === "before-flight") {
      await page.getByRole("button", { name: /Day 3 ·/ }).click();
      await expect(
        page.getByText("Park", { exact: true }).first(),
      ).toBeVisible();
      if (!(await panel.isVisible()))
        await page.getByRole("button", { name: "Ask Waypoint" }).click();
    }
    await throttle(times, 8);
    const count = await replies.count();
    const { timing, response, ok, start } = await ask(
      page,
      message,
      "/assistant",
      () => expect(replies).toHaveCount(count + 1, { timeout: 60000 }),
    );
    if (
      response &&
      ![
        "budget",
        "day-two",
        "move-dinner",
        "remove-museum",
        "move-tomorrow",
        "undo",
        "change-hotel",
        "afternoon-only",
      ].includes(goal)
    )
      times.push(start);
    const data: Suggestion = (await response?.json())?.data ?? {};
    const reply = await replies.last().innerText();
    const preview = await log
      .getByRole("button", {
        name: /Apply change|Add to itinerary|Save day to itinerary/,
      })
      .isVisible();
    const day = expected[goal === "before-flight" ? 2 : 0];
    const passed = ok && assess(goal, data, reply, day, preview);
    await verify();
    if (
      !passed ||
      goal === "coffee-before-lunch" ||
      goal === "respect-bookings"
    )
      await page.screenshot({
        path: output + "/" + group + "-" + goal + ".png",
      });
    let savedTime;
    if (
      dinner &&
      ((goal === "move-dinner" && passed) || (goal === "undo" && approved))
    ) {
      approved = goal === "move-dinner";
      await log
        .getByRole("button", {
          name: approved ? "Apply change" : "Undo timing edit",
        })
        .click();
      await expect(replies.last()).toContainText(
        approved ? "Saved to your itinerary." : "Previous timing restored.",
      );
      savedTime = approved ? "19:00" : "18:00";
      dinner.start_time = savedTime;
      dinner.revision++;
      expected[0].revision++;
      await verify();
    }
    const check = [
      "move-dinner",
      "coffee-before-lunch",
      "respect-bookings",
      "before-flight",
    ].includes(goal)
      ? "preview"
      : goal === "budget"
        ? "readback"
        : [
              "day-two",
              "undo",
              "remove-museum",
              "move-tomorrow",
              "change-hotel",
              "afternoon-only",
            ].includes(goal)
          ? "guidance"
          : "noUnrequestedProposal";
    save({
      goal,
      ...timing,
      check,
      pass: passed,
      unchangedBeforeApproval: true,
      preview,
      action: data.action,
      stop: data.stop,
      start: data.start || undefined,
      minutes: data.minutes || undefined,
      removals: data.remove?.length,
      visits: data.visits?.map((v) => ({
        start: v.start,
        minutes: v.minutes,
        coffee: v.name === "QA Coffee",
      })),
      savedTime,
    });
    if (group === "smoke") expect(passed, goal).toBe(true);
  }
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Daily itinerary" }),
  ).toBeVisible();
  await verify();
  if (dinner) {
    await page.getByRole("button", { name: "Ask Waypoint" }).click();
    await panel.getByRole("button", { name: "Show my schedule" }).click();
    await expect(replies.last()).toContainText(
      new RegExp("Dinner.*" + dinner.start_time),
    );
  }
  save({
    goal: "readback",
    reloaded: true,
    unchangedBookings: group === "bookings" ? bookings.length : 0,
    dinner: dinner?.start_time,
  });
  await page.close();
}

try {
  if (scenario === "all" || scenario === "intake") await planning("intake");
  if (scenario === "all" || scenario === "memory") await planning("memory");
  for (const group of [
    "edit",
    "multi",
    "bookings",
    "budget",
    "smoke",
  ] as const) {
    if (scenario === group || (scenario === "all" && group !== "smoke"))
      await daySequence(group);
  }
} finally {
  await browser.close();
}
