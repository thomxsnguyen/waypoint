import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
const benchmarks = resolve(process.env.QA_OUTPUT || "testing/user-simulation", "benchmarks");
mkdirSync(benchmarks, { recursive: true });
const client = new Client({ name: "approval-race", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [
      resolve(
        createRequire(import.meta.url).resolve("@playwright/mcp"),
        "../cli.js",
      ),
      "--headless",
      "--isolated",
      "--browser",
      "chrome",
    ],
  }),
);
async function race(page) {
  page.setDefaultTimeout(5500);
  await page.goto(TRIP_URL + "/itinerary");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  const rows = page.locator(".activity-card");
  await rows.first().getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Start time").fill("11:00");
  await page
    .getByRole("textbox", { name: "Notes", exact: true })
    .fill("Meet group after brunch");
  await page.getByRole("button", { name: "Save activity" }).click();
  await page.getByText("Meet group after brunch").first().waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other
    .getByRole("button", { name: "Sign in as traveler A" })
    .click({ timeout: 1500 })
    .catch(() => {});
  const btn = (p, n) => p.getByRole("button", { name: n, exact: true });
  async function preview(p) {
    await btn(p, "Optimize day").click();
    await btn(p, "Generate preview").click();
    await btn(p, "Apply proposed schedule").waitFor();
  }
  await Promise.all([preview(page), preview(other)]);
  const start = Date.now();
  await Promise.all([
    btn(page, "Apply proposed schedule").click(),
    btn(other, "Apply proposed schedule").click(),
  ]);
  await Promise.all(
    [page, other].map((p) =>
      p
        .getByText(/Approved schedule saved|itinerary changed|already applied/i)
        .first()
        .waitFor({ timeout: 3000 })
        .catch(() => {}),
    ),
  );
  const messages = await Promise.all(
    [page, other].map((p) =>
      p.locator("[role=alert],[role=status]").allTextContents(),
    ),
  );
  await page.reload();
  await rows.nth(1).waitFor();
  return {
    messages,
    elapsedMs: Date.now() - start,
    restored: await rows.allTextContents(),
  };
}
const code = race
  .toString()
  .replace("async function race(page)", "async (page)=>")
  .replace("TRIP_URL", JSON.stringify(process.argv[2]));
const { mapsScript } = await import(resolve("frontend/tests/fixtures/maps.ts"));
await client.callTool({
  name: "browser_run_code_unsafe",
  arguments: {
    code:
      'async page=>{await page.context().route("https://maps.googleapis.com/maps/api/js?**",r=>r.fulfill({contentType:"application/javascript",body:' +
      JSON.stringify(mapsScript) +
      "}))}",
  },
});
try {
  const r = await client.callTool({
    name: "browser_run_code_unsafe",
    arguments: { code },
  });
  writeFileSync(
    resolve(benchmarks, "concurrency.json"),
    JSON.stringify(
      {
        error: !!r.isError,
        evidence: r.content[0].text.split("### Ran Playwright code")[0],
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await client.close();
}
