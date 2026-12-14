import { test, expect } from "@playwright/test";
import { openTrip } from "./fixtures/trip";

test("only reviewed Gmail bookings persist and repeat imports skip saved messages", async ({
  page,
}) => {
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
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer test-only");
    const id = new URL(request.url()).pathname.split("/").pop();
    const json =
      id === "messages"
        ? { messages: [{ id: "a" }, { id: "b" }, { id: "c" }] }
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
  await page.goto("/trips");
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await openTrip(page, {
    name: "Winter trip",
    destination: "Mammoth Lakes",
    start_date: "2027-01-05",
    end_date: "2027-01-11",
    timezone: "America/Los_Angeles",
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
  await expect(card.getByRole("checkbox")).toHaveCount(2);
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
  await expect(card.getByRole("checkbox")).toHaveCount(1);
});
