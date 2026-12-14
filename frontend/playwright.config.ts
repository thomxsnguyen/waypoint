import { defineConfig } from "@playwright/test";
const out = "../qa-evidence/runs/" + (process.env.QA_RUN || "regression");
const noGmail = process.env.QA_NO_GMAIL === "1";
export default defineConfig({
  testDir: "./tests",
  testMatch: noGmail ? "**/unconfigured.case.ts" : "**/*.spec.ts",
  fullyParallel: false,
  workers: process.env.CI ? 2 : 3,
  timeout: 60000,
  expect: { timeout: 10000 },
  retries: 0,
  outputDir: out + "/results",
  reporter: [
    ["list"],
    ["html", { outputFolder: out + "/html", open: "never" }],
    ["json", { outputFile: out + "/results.json" }],
  ],
  use: {
    baseURL: "http://localhost:3100",
    timezoneId: "America/Los_Angeles",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "firefox",
      testIgnore: "**/performance.spec.ts",
      use: { browserName: "firefox" },
    },
    {
      name: "webkit",
      testIgnore: "**/performance.spec.ts",
      use: { browserName: "webkit" },
    },
  ],
  webServer: [
    {
      command: "go run -tags=e2e ./cmd/e2e",
      cwd: "../backend",
      url: "http://localhost:18080/health",
      timeout: 120000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "npm run dev -- --port 3100",
      url: "http://localhost:3100",
      timeout: 120000,
      reuseExistingServer: !process.env.CI && !noGmail,
      env: {
        WAYPOINT_E2E: "1",
        NEXT_PUBLIC_GMAIL_CLIENT_ID: noGmail ? "" : "test-client",
        NEXT_PUBLIC_API_BASE_URL: "http://localhost:18080",
        NEXT_PUBLIC_MAPS_BROWSER_API_KEY: "test-key",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
