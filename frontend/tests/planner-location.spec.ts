import { expect, test, type Page } from "./fixtures/test";

// The browser supplies the position. Waypoint uses its real city directory.
const location = { latitude: 34.052271, longitude: -118.243857, accuracy: 5 };
test.use({ geolocation: location, permissions: [] });

test("Plan near me uses the nearest city even when another city shares its name", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  // The smaller Cypress in California is separate from Cypress in Texas.
  await context.setGeolocation({ latitude: 33.81696, longitude: -118.03729 });
  await page.route("**/api/v1/planner-chat", (route) =>
    route.fulfill({
      json: {
        data: {
          brief: route.request().postDataJSON().brief,
          question:
            "Where will you be traveling from for your trip to Cypress?",
          ready: false,
        },
      },
    }),
  );
  await page.goto("/plan");
  await page.getByRole("button", { name: "Plan near me" }).click();
  const input = page.getByLabel("Message Waypoint");
  await expect(input).toHaveValue("Cypress");
  const submitted = page.waitForRequest("**/api/v1/planner-chat");
  await input.press("Enter");
  expect((await submitted).postDataJSON()).toMatchObject({
    brief: { destination: "Cypress" },
    message: "Cypress",
  });
  await expect(
    page.getByRole("button", { name: "Use my current location" }),
  ).toBeVisible();
});

async function openDeparture(page: Page) {
  const requests: { message: string }[] = [];
  const departure = "Where will you be traveling from for your trip to Kyoto?";
  await page.route("**/api/v1/planner-chat", (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const origin = requests.length > 1 ? body.message : "";
    return route.fulfill({
      json: {
        data: {
          brief: { destination: "Kyoto", origin },
          question: origin
            ? "When would you like your trip to start?"
            : departure,
          ready: false,
        },
      },
    });
  });
  await page.goto("/plan");
  const input = page.getByLabel("Message Waypoint");
  await input.fill("Kyoto");
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: departure })).toBeVisible();
  const locate = page.getByRole("button", { name: "Use my current location" });
  return { input, locate, requests };
}

test("location is opt-in and only the reviewed departure city reaches the planner", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await page.addInitScript(() => {
    const geo = navigator.geolocation;
    const getPosition = geo.getCurrentPosition.bind(geo);
    geo.getCurrentPosition = (...args) => {
      performance.mark("location-request");
      getPosition(...args);
    };
  });
  const { input, locate, requests } = await openDeparture(page);
  const count = () =>
    page.evaluate(
      () => performance.getEntriesByName("location-request").length,
    );
  expect(await count()).toBe(0);
  await locate.click();
  await expect(input).toHaveValue("Los Angeles");
  await expect(input).toBeEditable();
  expect(await count()).toBe(1);
  expect(requests).toHaveLength(1);
  await input.press("Enter");
  await expect(
    page.getByText("When would you like your trip to start?"),
  ).toBeVisible();
  expect(requests.map((request) => request.message)).toEqual([
    "Kyoto",
    "Los Angeles",
  ]);
  const storage = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  for (const coordinate of [location.latitude, location.longitude]) {
    expect(JSON.stringify(requests)).not.toContain(String(coordinate));
    expect(storage).not.toContain(String(coordinate));
  }
});

test("declining location preserves a typed city and allows retry after granting access", async ({
  page,
  context,
  browserName,
}) => {
  const { input, locate } = await openDeparture(page);
  await input.fill("Seattle");
  await locate.click();
  await expect(page.getByRole("status")).toContainText(/location|permission/i);
  await expect(input).toHaveValue("Seattle");
  await context.grantPermissions(["geolocation"]);
  await page.getByRole("button", { name: "Try again" }).click();
  // WebKit remembers the original denial for the lifetime of this document.
  // Verify the fallback, reload, and check the same draft with new permissions.
  if (browserName === "webkit") {
    await expect(page.getByRole("status")).toContainText("reload");
    await expect(input).toHaveValue("Seattle");
    await page.reload();
    await expect(input).toHaveValue("Seattle");
    await locate.click();
  }
  await expect(input).toHaveValue("Los Angeles");
});

test("a late position cannot overwrite a manual edit", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  const { input, locate } = await openDeparture(page);
  await page.evaluate((coords) => {
    navigator.geolocation.getCurrentPosition = (success) => {
      performance.mark("lookup-started");
      window.addEventListener(
        "deliver-position",
        () => success({ coords } as GeolocationPosition),
        { once: true },
      );
    };
  }, location);
  await locate.click();
  await page.waitForFunction(
    () => performance.getEntriesByName("lookup-started").length,
  );
  await input.fill("Seattle");
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("deliver-position"));
    // Allow the lookup and the resulting render to finish before checking.
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  });
  await expect(input).toHaveValue("Seattle");
});

test("unreliable or remote positions leave manual entry available", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ ...location, accuracy: 60000 });
  const { input, locate, requests } = await openDeparture(page);
  await locate.click();
  await expect(page.getByRole("status")).toContainText("nearby city");
  await expect(input).toHaveValue("");
  await context.setGeolocation({ latitude: 0, longitude: 0 });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("status")).toContainText("nearby city");
  await expect(input).toHaveValue("");
  await input.fill("Portland");
  await input.press("Enter");
  await expect(
    page.getByText("When would you like your trip to start?"),
  ).toBeVisible();
  expect(requests[1].message).toBe("Portland");
});
