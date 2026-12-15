import { expect, test, type Page } from "./fixtures/test";
import { readFileSync } from "node:fs";
import {
  destinationNames,
  suggestDestination,
} from "../lib/destination-spelling";

test("destination suggestions preserve the rest of an answer", () => {
  const names = destinationNames(
    JSON.parse(readFileSync("public/travel/cities.json", "utf8")),
  );
  for (const [answer, corrected] of [
    ["Kytoo for a week with my partner", "Kyoto for a week with my partner"],
    [
      "I want to go to Tokoy from Los Angeles",
      "I want to go to Tokyo from Los Angeles",
    ],
    ["San Fransisco, CA", "San Francisco, CA"],
    ["Mammoth Lkaes", "Mammoth Lakes"],
    ["New Yrok", "New York"],
    ["Japna", "Japan"],
    ["Las Vgeas", "Las Vegas"],
    [
      "Make me a 3 day LA itinerary without a car.",
      "Make me a 3 day Los Angeles itinerary without a car.",
    ],
    ["What to do in Kytoo just plan it", "What to do in Kyoto just plan it"],
    ["Plan a Kytoo trip", "Plan a Kyoto trip"],
    [
      "Plan a three-day Kytoo trip for two",
      "Plan a three-day Kyoto trip for two",
    ],
    ["Califronia", "California"],
    ["Mammoth", "Mammoth Lakes"],
    ["Maybe Mammoth next week?", "Maybe Mammoth Lakes next week?"],
    [
      "Mammoth from Seattle for 4 days",
      "Mammoth Lakes from Seattle for 4 days",
    ],
    ["Mammo", "Mammoth Lakes"],
    ["nyc", "New York City"],
    ["San Fran", "San Francisco"],
    ["Los Ang", "Los Angeles"],
  ]) {
    expect(
      suggestDestination(answer, names)?.choices[0].corrected,
      answer,
    ).toBe(corrected);
  }
  for (const answer of [
    "Kyoto",
    "São Paulo",
    "sao paulo",
    "A beach somewhere warm",
    "Japan",
    "Maui",
    "Alaska",
    "Africa",
    "snow",
    "Tahoe",
    "Mammoth Lakes",
    "Mammoth, Arizona",
    "England",
    "NY",
    "I'm undecided",
  ]) {
    expect(suggestDestination(answer, names), answer).toBeUndefined();
  }
});

test("Mammoth offers Mammoth Lakes before sending anything to the planner", async ({
  page,
}) => {
  const { messages, input } = await openPlanner(page);
  await input.fill("Mammoth");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: /Did you mean Mammoth Lakes/ }),
  ).toBeVisible();
  expect(messages).toHaveLength(0);
  await page.getByRole("button", { name: "Use Mammoth Lakes" }).click();
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    message: "Mammoth Lakes",
    brief: { destination: "Mammoth Lakes" },
  });
});

test("a partial name offers several matches and preserves trip details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { messages, input } = await openPlanner(page);
  await input.fill("Cabo for a week");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Which place did you mean?" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Cabo Frio" })).toBeVisible();
  await page.getByRole("button", { name: "Cabo San Lucas" }).click();
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages[0]).toMatchObject({
    message: "Cabo San Lucas for a week",
    brief: { destination: "Cabo San Lucas" },
  });
});

test("an unresolved destination asks for clarification and keeps the reply editable", async ({
  page,
}) => {
  const { messages, input } = await openPlanner(page);
  await page.route(
    "**/api/v1/planner-chat",
    (route) =>
      route.fulfill({
        json: {
          data: {
            question: "Where would you like to go?",
            brief: { destination: "" },
            ready: false,
          },
        },
      }),
    { times: 1 },
  );
  await input.fill("The lake near us");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Which city or region did you mean?" }),
  ).toBeVisible();
  await expect(input).toHaveValue("The lake near us");
  await input.fill("Mammoth Lakes");
  await input.press("Enter");
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages[0].brief?.destination).toBe("Mammoth Lakes");
});

async function openPlanner(page: Page) {
  const messages: { message: string; brief: { destination: string } | null }[] =
    [];
  await page.route("**/api/v1/planner-chat", async (route) => {
    const body = route.request().postDataJSON();
    messages.push(body);
    await route.fulfill({
      json: {
        data: {
          brief: body.brief,
          question:
            messages.length === 1
              ? "Where will you be traveling from?"
              : "When would you like your trip to start?",
          ready: false,
        },
      },
    });
  });
  await page.goto("/plan");
  await expect(
    page.getByRole("heading", { name: "Where would you like to go?" }),
  ).toBeVisible();
  return { messages, input: page.getByLabel("Message Waypoint") };
}

test("the traveler confirms the correction before sending and subsequent questions skip spelling prompts", async ({
  page,
}) => {
  const { messages, input } = await openPlanner(page);
  await input.fill("Kytoo for a week with my partner");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: /Did you mean Kyoto/ }),
  ).toBeVisible();
  expect(messages).toHaveLength(0);
  const accept = page.getByRole("button", { name: "Use Kyoto" });
  await expect(accept).toBeFocused();
  await accept.press("Enter");
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    message: "Kyoto for a week with my partner",
    brief: { destination: "Kyoto" },
  });
  await expect(input).toHaveValue("");
  await input.fill("New Yrok");
  await input.press("Enter");
  await expect(
    page.getByText("When would you like your trip to start?"),
  ).toBeVisible();
  expect(messages.map((m) => m.message)).toEqual([
    "Kyoto for a week with my partner",
    "New Yrok",
  ]);
});

test("on mobile the traveler can edit a suggestion or keep the original spelling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { messages, input } = await openPlanner(page);
  await input.fill("Mammoth Lkaes");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Use Mammoth Lakes" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await input.fill("Kytoo");
  await expect(
    page.getByRole("button", { name: "Use Mammoth Lakes" }),
  ).toHaveCount(0);
  await input.press("Enter");
  await page.getByRole("button", { name: "Keep “Kytoo”" }).click();
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    message: "Kytoo",
    brief: { destination: "Kytoo" },
  });
});

test("missing city data does not prevent answering the destination question", async ({
  page,
}) => {
  await page.route("**/travel/cities.json", (route) => route.abort());
  const { messages, input } = await openPlanner(page);
  await input.fill("Somewhere warm");
  await input.press("Enter");
  await expect(
    page.getByText("Where will you be traveling from?"),
  ).toBeVisible();
  expect(messages.map((m) => m.message)).toEqual(["Somewhere warm"]);
});
