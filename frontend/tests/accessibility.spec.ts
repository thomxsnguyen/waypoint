import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./fixtures/test";
import { create, login } from "./fixtures/traveler";

const screens = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1024, 768],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
];
async function stable(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
}
async function visit(page: Page, check: (name: string) => Promise<void>) {
  await page.goto("/");
  await check("home");
  await page.getByRole("link", { name: /Start planning/ }).click();
  await expect(page.getByLabel("Message Waypoint")).toBeEditable();
  await check("planner");
  await create(page);
  await login(page);
  await expect(page.getByRole("link", { name: /Open trip/ })).toBeVisible();
  await check("dashboard");
  await page.getByRole("link", { name: /Open trip/ }).click();
  await expect(
    page.getByRole("link", { name: /Open itinerary/ }),
  ).toBeVisible();
  await check("overview");
  const edit = page.getByRole("button", { name: "Edit trip" });
  await edit.click();
  await expect(page.getByLabel("Trip name")).toBeVisible();
  await check("edit");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Organizer" }).click();
  await expect(
    page.getByRole("button", { name: "Add reservation" }),
  ).toBeVisible();
  await check("organizer");
  await page.getByRole("link", { name: "Trip planner" }).click();
  await expect(
    page.getByRole("region", { name: "Choose itinerary day" }),
  ).toBeVisible();
  await check("itinerary");
  await page.getByRole("button", { name: "Ask Waypoint" }).click();
  await expect(page.getByLabel("Message Waypoint")).toBeVisible();
  await check("chat");
}
test.use({ reducedMotion: "reduce" });
test("nine viewport widths · layout, reachability, dialog and navigation", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const failures: string[] = [];
  const measures: unknown[] = [];
  await visit(page, async (name) => {
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      await stable(page);
      const result = await page.evaluate(() => {
        const root = document.documentElement;
        const visible = [
          ...document.querySelectorAll<HTMLElement>(
            "dialog[open], main button, main a, header a, main input,main select,main textarea",
          ),
        ].filter((n) => n.offsetWidth && n.offsetHeight);
        const bad = visible
          .filter((n) => {
            const b = n.getBoundingClientRect();
            if (n.closest(".day-tabs, [hidden], [aria-hidden=true]"))
              return false;
            for (
              let p = n.parentElement;
              p && p !== document.body;
              p = p.parentElement
            )
              if (
                ["scroll", "auto"].includes(getComputedStyle(p).overflowX) &&
                p.scrollWidth > p.clientWidth
              )
                return false;
            return (
              b.left < -1 ||
              b.right > root.clientWidth + 1 ||
              (n.matches("dialog") &&
                (b.y < 0 || b.bottom > root.clientHeight + 1))
            );
          })
          .map(
            (n) =>
              n.getAttribute("aria-label") ||
              n.textContent?.trim().slice(0, 40) ||
              n.tagName,
          );
        return {
          overflow: root.scrollWidth - root.clientWidth,
          bad,
          controls: visible.length,
        };
      });
      measures.push({ name, width, height, ...result });
      if (result.overflow > 1 || result.bad.length)
        failures.push(name + " " + width + " " + JSON.stringify(result));
      if (width === 320 && info.project.name === "chromium")
        await info.attach(name, {
          body: await page.screenshot(),
          contentType: "image/png",
        });
    }
  });
  await info.attach("layout", {
    body: JSON.stringify(measures),
    contentType: "application/json",
  });
  expect(failures).toEqual([]);
});
test("axe WCAG A and AA · eight screens and overlays", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const results: Record<string, unknown> = {};
  const failures: string[] = [];
  await visit(page, async (name) => {
    await stable(page);
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    results[name] = {
      passes: audit.passes.length,
      incomplete: audit.incomplete.map((v) => v.id),
      violations: audit.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    };
    failures.push(
      ...audit.violations.map((v) => name + " " + v.id + " " + v.nodes.length),
    );
  });
  await info.attach("axe", {
    body: JSON.stringify(results),
    contentType: "application/json",
  });
  expect(failures).toEqual([]);
});
test("keyboard opens and dismisses a dialog, restores focus at 200% reflow", async ({
  page,
}) => {
  const trip = await create(page);
  await login(page, "/trips/" + trip.id);
  await page.setViewportSize({ width: 640, height: 400 });
  const edit = page.getByRole("button", { name: "Edit trip" });
  await edit.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Close dialog")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Trip name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("mobile chat stays in navigation and each day label fits its button", async ({
  page,
}, info) => {
  const trip = await create(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await login(page, "/trips/" + trip.id + "/itinerary");
  const days = page.getByRole("region", { name: "Choose itinerary day" });
  const buttons = days.getByRole("button");
  await expect(buttons).toHaveCount(5);
  const chat = page.getByRole("button", { name: "Ask Waypoint" });
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(chat).toBeVisible();
  for (const [width, height] of screens.slice(0, 4)) {
    await page.setViewportSize({ width, height });
    await stable(page);
    const overflow = await buttons.evaluateAll((elements) =>
      elements.map((el) => el.scrollWidth - el.clientWidth),
    );
    expect
      .soft(Math.max(...overflow), "day label at " + width)
      .toBeLessThanOrEqual(1);
    const dock = (await nav.boundingBox())!;
    const launcher = (await chat.boundingBox())!;
    const saved = (await nav
      .getByRole("link", { name: "Saved places" })
      .boundingBox())!;
    expect.soft(launcher.y, "chat at " + width).toBeGreaterThanOrEqual(dock.y);
    expect
      .soft(launcher.x, "last link at " + width)
      .toBeGreaterThanOrEqual(saved.x + saved.width);
    expect.soft(launcher.y + launcher.height).toBeLessThanOrEqual(height);
    if (width === 320)
      await info.attach("navigation", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
  }
  await buttons.last().click();
  await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
  await chat.click();
  await expect(page.getByLabel("Message Waypoint")).toBeFocused();
});
