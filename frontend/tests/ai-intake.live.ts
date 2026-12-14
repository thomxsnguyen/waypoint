// Opt-in discovery run. Use only with a local Waypoint server and local Ollama.
// No account, itinerary creation, Maps or Gmail requests are needed.
import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

const prompts = [
  "I have $1,500 and a week off. Where should I go?",
  "idk just make it fun",
  "somewhere cheap",
  "plan japan for me",
  "i dont wanna walk that much",
  "make it cheaper",
  "actually lets do korea instead",
  "can u just do everything",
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
];
const regression = [
  "I want to go to Tokyo for 5 days. Plan everything for me.",
  "LA",
  "April 10, 2027",
  "1",
];
const isolated = process.env.QA_ISOLATED === "1";
const group = ["Plan a 4-day Las Vegas trip for 6 friends."];
const scenarios =
  process.env.QA_SCENARIO === "C"
    ? ([["group", group]] as const)
    : ([
        ["undecided", prompts],
        ["solo", regression],
      ] as const);
const output = process.env.QA_OUTPUT || "../qa-evidence/live-ai";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch();
const times: number[] = [];
const unexpected: string[] = [];
try {
  for (const [name, messages] of scenarios) {
    const page = await browser.newPage({ timezoneId: "America/Los_Angeles" });
    const records: unknown[] = [];
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname !== "/api/v1/planner-chat") {
        unexpected.push(url.pathname);
        return route.abort();
      }
      if (!isolated) return route.continue();
      url.port = "18081";
      return route.continue({ url: url.href });
    });
    const host = isolated ? "http://localhost:3100" : "http://localhost:3000";
    await page.goto(host + "/plan");
    const input = page.getByRole("textbox", { name: "Message Waypoint" });
    const heading = page.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText("Where would you like to go?", {
      timeout: 15000,
    });
    for (const message of messages) {
      // Respect the API's rolling public intake allowance of 15 calls/minute.
      if (times.length >= 15) {
        const remaining = times.shift()! + 60500 - Date.now();
        if (remaining > 0) await pause(remaining);
      }
      const prior = await heading.innerText();
      await input.fill(message);
      const start = Date.now();
      times.push(start);
      const result = page.waitForResponse(
        (r) =>
          r.url().endsWith("/planner-chat") && r.request().method() === "POST",
        { timeout: 60000 },
      );
      await input.press("Enter");
      // A direct answer can resolve before the browser paints a loading state.
      // In that case record no spinner measurement, and still require the
      // rendered reply and saved draft to match below.
      const feedbackMS = await Promise.race([
        page
          .getByText("Preparing your next question")
          .waitFor({ state: "visible", timeout: 5000 })
          .then(() => Date.now() - start),
        result.then(() => null),
      ]);
      if (feedbackMS === null)
        expect(
          Date.now() - start,
          "reply without a loading indicator",
        ).toBeLessThan(200);
      const response = await result;
      const data = await response.json();
      if (response.ok()) {
        const expected = data.data.ready
          ? "Ready to build your itinerary, or would you like to change anything?"
          : data.data.question === "Where would you like to go?"
            ? /^(Which trip sounds like you|Which city or region did you mean)\?$/
            : data.data.question;
        await expect(heading).toHaveText(expected);
        await expect
          .poll(() =>
            page.evaluate(() => {
              const state = JSON.parse(
                sessionStorage.getItem("waypoint.planner-conversation.v1") ||
                  "{}",
              );
              return {
                brief: state.brief,
                question: state.question,
                ready: state.ready,
                last: state.turns.at(-2)?.text,
                length: state.turns.length,
              };
            }),
          )
          .toEqual({
            ...data.data,
            last: message,
            length: (records.length + 1) * 2 + 1,
          });
      } else {
        await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
        await expect(input).toHaveValue(message);
      }
      const ms = Date.now() - start;
      const next = await heading.innerText();
      const turn = {
        message,
        feedbackMS,
        ms,
        status: response.status(),
        today: response.request().postDataJSON().today,
        preferences: await page.evaluate(
          () =>
            JSON.parse(
              sessionStorage.getItem("waypoint.planner-conversation.v1")!,
            ).preferences,
        ),
        prior,
        next,
        repeated: prior === next,
        ...data.data,
        error: data.error?.message,
      };
      records.push(turn);
      console.log(JSON.stringify(turn));
      writeFileSync(
        output + "/" + name + ".json",
        JSON.stringify(records, null, 2) + "\n",
      );
      expect(response.ok()).toBeTruthy();
      expect(unexpected).toEqual([]);
    }
    await page.screenshot({
      path: output + "/" + name + ".png",
      fullPage: true,
    });
    if (isolated && name === "group") {
      expect(records[0]).toMatchObject({
        brief: {
          destination: "Las Vegas",
          days: 4,
          travelers: 6,
          companion: "Friends",
        },
      });
    } else if (isolated && name === "solo") {
      await expect(
        page.getByText(
          "Los Angeles to Tokyo · 2027-04-10 through 2027-04-14 (5 days). Travelers: 1 · Solo.",
        ),
      ).toBeVisible();
    } else if (isolated) {
      const tomorrow = new Date((records[9] as { today: string }).today);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      expect(records[3]).toMatchObject({
        brief: { destination: "Japan", days: 7 },
      });
      expect(records[6]).toMatchObject({
        brief: { destination: "Korea", origin: "" },
      });
      expect(records.at(-1)).toMatchObject({
        preferences: "Trip budget $1,500",
        brief: {
          destination: "Korea",
          origin: "",
          days: 7,
          start: tomorrow.toISOString().slice(0, 10),
          travelers: 5,
        },
      });
    }
    await page.close();
  }
} finally {
  await browser.close();
}
