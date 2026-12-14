import { test, expect } from "@playwright/test";
import { openTrip } from "./fixtures/trip";

test.beforeEach(async ({ page }) => {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
 window.google.accounts={oauth2:{initTokenClient: opts=>({requestAccessToken(){
 if(opts.scope!=="https://www.googleapis.com/auth/gmail.readonly") throw Error();
 opts.callback({access_token:'test-only',expires_in:3600});
 }})}};`,
    }),
  );
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: "Winter trip",
    destination: "Mammoth Lakes",
    start_date: "2027-01-05",
    end_date: "2027-01-11",
    timezone: "America/Los_Angeles",
  });
});

test("Gmail failures distinguish disabled API and missing consent without displaying raw errors", async ({
  page,
}) => {
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  for (const [reason, expected] of [
    ["SERVICE_DISABLED", "Enable the Gmail API"],
    ["ACCESS_TOKEN_SCOPE_INSUFFICIENT", "allow Waypoint to read email"],
  ]) {
    await page.route(
      "https://gmail.googleapis.com/**",
      (route) =>
        route.fulfill({
          status: 403,
          json: { error: { message: "private data", details: [{ reason }] } },
        }),
      { times: 1 },
    );
    await card.getByRole("button", { name: "Connect Gmail" }).click();
    await expect(card.getByRole("status")).toContainText(expected);
    await expect(card).not.toContainText("private data");
  }
});

test("only reviewed Gmail bookings persist and repeat imports skip saved messages", async ({
  page,
}) => {
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer test-only");
    const id = new URL(request.url()).pathname.split("/").pop();
    if (id === "messages") {
      const q = new URL(request.url()).searchParams.get("q")!;
      expect(q).toContain("flight");
      expect(q).toContain("from:airbnb.com");
      expect(q).toContain("} {reservation");
      expect(q).not.toContain("Mammoth");
    }
    if (id === "ad" || id === "account")
      return route.fulfill({
        json: {
          id,
          snippet: "Mammoth Lakes Jan 5, 2027",
          payload: {
            headers: [
              {
                name: "Subject",
                value:
                  id === "ad"
                    ? "Hotel deals for your trip"
                    : "Verification code",
              },
            ],
          },
        },
      });
    const json =
      id === "messages"
        ? {
            messages: [
              { id: "a" },
              { id: "b" },
              { id: "c" },
              { id: "ad" },
              { id: "account" },
            ],
          }
        : {
            id,
            snippet:
              id === "c"
                ? "Paris, March 2, 2028"
                : "Jan 5, 2027 confirmation code: ABC123",
            payload: {
              headers: [
                {
                  name: "Subject",
                  value:
                    id === "a"
                      ? "Airbnb confirmed"
                      : id === "b"
                        ? "Flight confirmed"
                        : "Hotel in Paris",
                },
              ],
            },
          };
    await route.fulfill({ json });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  async function scan() {
    await card.getByText("Import from Gmail").click();
    await card
      .getByRole("button", { name: /Connect Gmail|Search again/ })
      .click();
    await expect(
      card.getByRole("checkbox", { name: "Flight confirmed" }),
    ).toBeVisible();
  }
  await scan();
  await expect(card.getByRole("checkbox")).toHaveCount(3);
  await expect(
    card.getByRole("checkbox", { name: /Hotel in Paris/ }),
  ).toBeVisible();
  await expect(card.getByText(/Mar 2, 2028/)).toBeVisible();
  await card.getByRole("checkbox", { name: "Airbnb confirmed" }).check();
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue(
    "2027-01-05",
  );
  await expect(card.getByLabel("Confirmation reference")).toHaveValue("ABC123");
  await card.getByLabel("Booking name").fill("Snow cabin");
  await card.getByText("Import selected (1)").click();
  await expect(card.getByText("Saved to your trip.")).toBeVisible();
  await page.reload();
  await expect(card.getByText("Snow cabin")).toBeVisible();
  await expect(card.getByText("Flight confirmed")).toHaveCount(0);
  await scan();
  await expect(card.getByRole("checkbox")).toHaveCount(2);
});

test("stay search accepts missing dates, pages older results and supports direct lookup", async ({
  page,
}) => {
  const queries: string[] = [];
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").pop();
    if (id === "messages") {
      const q = url.searchParams.get("q")!;
      queries.push(q);
      const older = url.searchParams.get("pageToken") === "older";
      return route.fulfill({
        json:
          older || q.includes('"CABIN234"')
            ? { messages: [{ id: "stay" }] }
            : { messages: [], nextPageToken: "older" },
      });
    }
    return route.fulfill({
      json: {
        id,
        snippet: "Welcome! Your instructions are inside.",
        payload: {
          headers: [
            { name: "Subject", value: "Your stay at Pine Lodge" },
            { name: "From", value: "host@airbnb.com" },
          ],
        },
      },
    });
  });
  const card = page.getByRole("region", { name: "Your bookings" });
  await card.getByText("Import from Gmail").click();
  await card.getByLabel("Booking search").selectOption("stays");
  await card.getByText("Connect Gmail", { exact: true }).click();
  await card.getByText("Show older emails").click();
  const stay = card.getByRole("checkbox", { name: "Your stay at Pine Lodge" });
  await expect(stay).toBeVisible();
  expect(queries[0]).toContain("from:booking.com");
  expect(queries[0]).toContain("from:airbnb.com");
  expect(queries[0]).toContain("subject:stay");
  await card.getByLabel("Booking search").selectOption("all");
  await card.getByLabel("Search Gmail").fill("CABIN234");
  await card.getByText("Search again").click();
  await stay.check();
  expect(queries[2]).toContain('"CABIN234"');
  await expect(card.getByRole("combobox", { name: "Type" })).toHaveValue(
    "Airbnb",
  );
  await expect(card.getByLabel("Date", { exact: true })).toHaveValue("");
});
