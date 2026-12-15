import { test, expect, type Page } from "./fixtures/test";
import { create, login, read } from "./fixtures/traveler";
import { bundled, spanish } from "./audit-providers.fixtures";
import type { Organizer } from "../lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const paste = async (page: Page, body: string) => {
  await button(page, "Paste or upload").click();
  await page.getByLabel("Paste confirmation").fill(body);
  await button(page, "Review confirmation").click();
};
const reservations = async (page: Page, path: string) =>
  ((await read(page, path + "/organizer")) as Organizer).reservations;
const outbound = `Your flight itinerary
Confirmation code: JET812
UA811 LAX → HND
Departure: Apr 9, 2030 10:05
Arrival: Apr 10, 2030 15:00
Passenger: Jordan Lee
Total paid: USD 435.90
Private text stays here`;

test("paste a ticket, review the extracted fields, then save once without connecting to Google", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  const external: string[] = [];
  const writes: string[] = [];
  page.on("request", (r) => {
    if (/gmail\.googleapis|accounts\.google/.test(r.url()))
      external.push(r.url());
    if (r.method() === "PUT") writes.push(r.postData()!);
  });
  await login(page, path);
  await paste(page, outbound);
  const card = page.getByRole("region", { name: "Your bookings" });
  await expect(card.getByRole("checkbox")).not.toBeChecked();
  await expect(card).toContainText("Jordan Lee");
  await expect(card).toContainText("USD 435.90");
  expect(await reservations(page, path)).toEqual([]);
  await card.getByRole("checkbox").check();
  await button(page, "Import selected (1)").click();
  await expect(card).toContainText("Saved to your trip.");
  const saved = await reservations(page, path);
  expect(saved).toMatchObject([
    {
      source: "paste",
      reference: "JET812",
      kind: "Flight",
      details: {
        total: "USD 435.90",
        segments: [
          {
            origin: "LAX",
            destination: "HND",
            departure_date: "2030-04-09",
            arrival_date: "2030-04-10",
            departure_time: "10:05",
            arrival_time: "15:00",
            passengers: ["Jordan Lee"],
          },
        ],
      },
    },
  ]);
  await page.reload();
  await paste(page, outbound);
  await expect(card).toContainText("already saved");
  await expect(card.getByRole("checkbox")).toHaveCount(0);
  expect(await reservations(page, path)).toEqual(saved);
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toMatch(/Private text|originalSubject|change|selected/);
  expect(external).toEqual([]);
});

test("Organizer handles a partial bundled import, the remaining ticket and a Spanish stay", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  await login(page, path + "/organizer");
  await paste(page, bundled.body);
  const check = page.getByRole("checkbox");
  await expect(check).toHaveCount(2);
  await check.first().check();
  await button(page, "Import selected (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  await paste(page, bundled.body);
  await expect(check).toHaveCount(1);
  await check.check();
  await button(page, "Import selected (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  await paste(page, spanish.body);
  await check.check();
  await button(page, "Import selected (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  expect(await reservations(page, path)).toMatchObject([
    {
      reference: "TRV321",
      details: { segments: [{ flight_number: "AA212" }] },
    },
    {
      reference: "TRV332",
      details: { segments: [{ flight_number: "UA119" }] },
    },
    {
      name: "Hotel Jardín",
      kind: "Hotel",
      date: "2027-01-08",
      details: { checkout: "2027-01-10" },
    },
  ]);
});
