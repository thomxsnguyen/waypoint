// Opt-in live model evaluation against the isolated e2e service only.
// The database, account, commitments and Places responses are test fixtures.
import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import type { Day, Trip } from "../lib/types";

const prompts = [
  "i dont wanna walk that much",
  "make it cheaper",
  "remove that",
  "move it to tomorrow",
  "i wanna sleep in",
  "add some good food places",
  "nothing before 10am",
  "we already have a hotel",
  "make day 3 less packed",
  "keep my reservations but change everything else",
  "what if it rains",
  "we have a flight at 6pm",
  "nvm undo that",
  "actually theres 5 of us now",
  "make it more organized",
  "Move the first stop to 11:30 am",
];
const output = process.env.QA_OUTPUT || "../qa-evidence/live-ai";
const guardsOnly = process.env.QA_GUARDS_ONLY === "1";
const guidance = new Map([
  ["remove that", "choose Remove"],
  ["move it to tomorrow", "Itinerary day"],
  ["make day 3 less packed", "select Day 3"],
  ["nvm undo that", "Undo timing edit"],
]);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    userAgent: "WaypointQA/" + randomUUID(),
  });
  await page.route("https://**/*", (r) => r.fulfill({ status: 204 }));
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    url.port = "18081";
    return route.continue({ url: url.href });
  });
  async function api<T>(
    path: string,
    method = "GET",
    data?: unknown,
  ): Promise<T> {
    const req = await page.request.fetch(
      "http://127.0.0.1:18081/api/v1" + path,
      { method, headers: { Authorization: "Bearer e2e-user-a" }, data },
    );
    expect(req.ok(), await req.text()).toBeTruthy();
    return (await req.json()).data;
  }
  const trip = await api<Trip>("/trips", "POST", {
    name: "QA Tokyo weekend",
    destination: "Tokyo",
    start_date: "2027-04-10",
    end_date: "2027-04-14",
    timezone: "Asia/Tokyo",
    description: "",
  });
  const root = "/trips/" + trip.id;
  const days = () => api<Day[]>(root + "/days");
  const organizer = () => api<Record<string, unknown>>(root + "/organizer");
  const [first] = await days();
  for (const [name, start] of [
    ["Garden visit", "09:00"],
    ["Lunch", "13:00"],
  ]) {
    await api("/days/" + first.id + "/activities", "POST", {
      name,
      start_time: start,
      duration_minutes: 45,
      notes: "",
    });
  }
  const schedule = await days();
  const original = await organizer();
  const commitments = await api(root + "/organizer", "PUT", {
    ...original,
    budget: 150000,
    reservations: [
      {
        kind: "Hotel",
        name: "Test stay",
        date: first.date,
        reference: "QA-STAY",
      },
      {
        kind: "Flight",
        name: "Flight at 6 pm",
        date: first.date,
        reference: "QA-FLIGHT",
      },
    ],
  });
  await page.goto("http://localhost:3100/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  await page
    .getByRole("region", { name: "Waypoint help" })
    .getByRole("button", { name: trip.name })
    .click();
  const panel = page.getByRole("region", { name: "Trip assistant" });
  const input = panel.getByRole("textbox");
  const replies = panel.getByRole("log").locator('[data-role="Waypoint"]');
  const events: unknown[] = [];
  const times: number[] = [];
  for (const message of prompts) {
    if (guardsOnly && !guidance.has(message) && message !== prompts.at(-1))
      continue;
    // The authenticated day assistant accepts eight requests per minute.
    if (times.length >= 8) {
      const remaining = times.shift()! + 60500 - Date.now();
      if (remaining > 0) await pause(remaining);
    }
    await input.fill(message);
    const start = Date.now();
    times.push(start);
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/assistant") && r.request().method() === "POST",
      { timeout: 60000 },
    );
    await input.press("Enter");
    const res = await response;
    await expect(replies).toHaveCount(events.length + 1);
    const text = await replies.last().innerText();
    const ms = Date.now() - start;
    const result = await res.json();
    // Before confirmation no request may change the itinerary or organizer.
    expect(await days()).toEqual(schedule);
    expect(await organizer()).toEqual(commitments);
    const record = {
      message,
      text,
      ms,
      status: res.status(),
      action: result.data?.action,
      unchanged: true,
      approval: await panel
        .getByRole("log")
        .getByRole("button")
        .allTextContents(),
    };
    events.push(record);
    console.log(JSON.stringify(record));
    writeFileSync(output + "/day.json", JSON.stringify(events, null, 2) + "\n");
    if (guidance.has(message)) {
      expect(text).toContain(guidance.get(message)!);
      expect(record.approval).toEqual([]);
    }
  }
  await page.screenshot({ path: output + "/day.png" });
  const apply = panel.getByRole("button", { name: "Apply change" });
  await expect(replies.last()).toContainText("Garden visit");
  await expect(replies.last()).toContainText("09:00 → 11:30");
  const patch = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" &&
      r.url().endsWith("/activities/" + schedule[0].activities[0].id),
  );
  await apply.click();
  expect((await patch).ok()).toBeTruthy();
  const saved = await days();
  schedule[0].activities[0].start_time = "11:30";
  schedule[0].activities[0].revision++;
  schedule[0].revision++;
  expect(saved).toEqual(schedule);
  expect(await organizer()).toEqual(commitments);
  await page.reload();
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  await page
    .getByRole("region", { name: "Waypoint help" })
    .getByRole("button", { name: trip.name })
    .click();
  await panel.getByRole("button", { name: "Show my schedule" }).click();
  await expect(replies.last()).toContainText(/Garden visit.*11:30/);
  await page.screenshot({ path: output + "/day-reload.png" });
} finally {
  await browser.close();
}
