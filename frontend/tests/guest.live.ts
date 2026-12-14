// Optional read-only check against the local Clerk-enabled application.
// Never submit credentials, start an OAuth redirect or create an account.
import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const dir = "../qa-evidence/guest";
  mkdirSync(dir, { recursive: true });
  await page.goto("http://localhost:3000/");
  await page.getByRole("link", { name: /My trips/ }).click();
  await expect(page.getByRole("status")).toContainText(
    "Connected to the planning API",
    { timeout: 15000 },
  );
  const dialog = page.getByRole("dialog");
  const evidence = [];
  for (const name of ["Sign in", "Create account"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Google/ })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: /Email/ })).toBeVisible();
    evidence.push(await dialog.ariaSnapshot());
    await page.screenshot({
      path: dir + "/" + name.replace(" ", "-") + ".png",
    });
    await dialog.getByRole("button", { name: "Close modal" }).click();
    await expect(dialog).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Terms" }).click();
  await expect(
    page.getByRole("heading", { name: "Terms of use" }),
  ).toBeVisible();
  writeFileSync(dir + "/guest.txt", evidence.join("\n"));
  console.log(
    "PASS Clerk sign in and registration dialogs, Google option, dismiss, status and Terms",
  );
} finally {
  await browser.close();
}
