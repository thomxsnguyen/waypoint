import { parseConfirmation } from "../lib/gmail";
import { test, expect, type Page } from "./fixtures/test";
import { create, login, read, tokyo } from "./fixtures/traveler";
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

const delay = outbound
  .replace("Your flight itinerary", "Your flight was rescheduled")
  .replace("15:00", "21:15")
  .split("Passenger:")[0];
const cancellation = "Flight cancelled\nConfirmation code: JET812";

test("pasted changes require approval, preserve the original ID and passenger fields, and can be replayed", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  await login(page, path);
  await paste(page, outbound);
  const check = page.getByRole("checkbox");
  await check.check();
  await button(page, "Import selected (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  const [saved] = await reservations(page, path);
  await paste(page, delay);
  await expect(check).not.toBeChecked();
  await expect(
    page.getByText("Schedule change", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("fieldset")).toContainText("15:00");
  await expect(page.locator("fieldset")).toContainText("21:15");
  await check.check();
  await button(page, "Close").click();
  expect(await reservations(page, path)).toEqual([saved]);
  await paste(page, delay);
  await check.check();
  await button(page, "Apply selected changes (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  const [newTime] = await reservations(page, path);
  expect(newTime).toEqual({
    ...saved,
    details: {
      ...saved.details,
      segments: [{ ...saved.details!.segments![0], arrival_time: "21:15" }],
    },
  });
  await paste(page, delay);
  await expect(page.getByRole("status")).toContainText("already saved");
  await button(page, "Close").click();
  await paste(page, cancellation);
  await expect(page.getByText("Cancellation notice")).toBeVisible();
  expect(await reservations(page, path)).toEqual([newTime]);
  await check.check();
  await button(page, "Apply selected changes (1)").click();
  await expect(button(page, "Paste or upload")).toBeVisible();
  await page.reload();
  await expect(page.locator(".booking-row")).toContainText("Cancelled");
  expect(await reservations(page, path)).toEqual([
    { ...newTime, status: "cancelled" },
  ]);
  await paste(page, outbound);
  await expect(page.getByRole("status")).toContainText("already saved");
  await expect(check).toHaveCount(0);
});

test("Gmail detects a reschedule and a cancellation while filtering unmatched notices and old receipts", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  const messages = [
    delay,
    outbound,
    cancellation.replace("JET812", "CANCEL1"),
    outbound.replace("JET812", "CANCEL1"),
  ];
  const queries: string[] = [];
  await page.route("https://accounts.google.com/gsi/client**", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `window.google=window.google||{};google.accounts={oauth2:{initTokenClient:o=>({requestAccessToken(){o.callback({access_token:"test",expires_in:3600})}})}}`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (r) => {
    const url = new URL(r.request().url());
    const id = url.pathname.split("/").pop()!;
    if (id === "messages") {
      queries.push(url.searchParams.get("q")!);
      const ids = messages.map((_, i) => ({ id: String(i) }));
      if (messages.length === 5) ids.unshift(ids.pop()!);
      return r.fulfill({ json: { messages: ids } });
    }
    const [subject, ...body] = messages[Number(id)].split("\n");
    return r.fulfill({
      json: {
        id,
        payload: {
          headers: [{ name: "Subject", value: subject }],
          mimeType: "text/plain",
          body: { data: Buffer.from(body.join("\n")).toString("base64url") },
        },
      },
    });
  });
  await login(page, path);
  await paste(page, outbound);
  const check = page.getByRole("checkbox");
  await check.check();
  await button(page, "Import selected (1)").click();
  await expect(button(page, "Import from Gmail")).toBeVisible();
  const [saved] = await reservations(page, path);
  await button(page, "Import from Gmail").click();
  await button(page, "Connect Gmail").click();
  await expect(page.getByRole("status")).toContainText("4 emails checked");
  await expect(check).toHaveCount(1);
  await expect(
    page.getByText("Schedule change", { exact: true }),
  ).toBeVisible();
  expect(await reservations(page, path)).toEqual([saved]);
  await check.check();
  await button(page, "Apply selected changes (1)").click();
  await expect(button(page, "Import from Gmail")).toBeVisible();
  const [newTime] = await reservations(page, path);
  expect(newTime.details!.segments![0].arrival_time).toBe("21:15");
  messages.push(cancellation);
  await button(page, "Import from Gmail").click();
  await expect(page.getByRole("status")).toContainText("5 emails checked");
  expect(queries[0]).toContain("subject:cancelled");
  expect(queries[0]).not.toContain("-subject:cancel");
  await expect(page.getByText("Cancellation notice")).toBeVisible();
  await expect(check).not.toBeChecked();
  expect(await reservations(page, path)).toEqual([newTime]);
  await check.check();
  await button(page, "Apply selected changes (1)").click();
  await expect(button(page, "Import from Gmail")).toBeVisible();
  expect(await reservations(page, path)).toEqual([
    { ...newTime, status: "cancelled" },
  ]);
});

test("suggest the matching airport trip but only redirect a save after an explicit choice", async ({
  page,
}) => {
  const osaka = await create(page, {
    ...tokyo,
    name: "Osaka break",
    destination: "Osaka",
  });
  const right = await create(page, { ...tokyo, name: "Tokyo holiday" });
  const here = "/trips/" + osaka.id;
  const there = "/trips/" + right.id;
  await login(page, here);
  await paste(page, outbound);
  await expect(page.getByText(/Suggested trip · Tokyo holiday/)).toBeVisible();
  await expect(page.getByText("Saving to Osaka break")).toBeVisible();
  const check = page.getByRole("checkbox");
  await check.check();
  expect(await reservations(page, here)).toEqual([]);
  expect(await reservations(page, there)).toEqual([]);
  await button(page, "Save to Tokyo holiday").click();
  await expect(page.getByRole("status")).toContainText(
    "Saved to Tokyo holiday.",
  );
  await expect(
    page.getByRole("link", { name: /Review booking costs/ }),
  ).toHaveAttribute("href", there + "/organizer#reservations-heading");
  expect(await reservations(page, here)).toEqual([]);
  const saved = await reservations(page, there);
  expect(saved).toMatchObject([{ reference: "JET812" }]);
  await paste(page, outbound);
  await check.check();
  await button(page, "Save to Tokyo holiday").click();
  await expect(page.getByRole("status")).toContainText("already saved");
  expect(await reservations(page, there)).toEqual(saved);
  expect(await reservations(page, here)).toEqual([]);
});

test("labelled passenger lists stay on their own flight leg, and missing passenger names stay empty", async () => {
  const raw = `Flight confirmation
Confirmation code: ANA901
JL812 NRT → KIX
Departure: Apr 9, 2030 10:05
Arrival: Apr 9, 2030 11:15
Passenger: Jordan Lee
NH821 KIX → HND
Departure: Apr 10, 2030 10:05
Arrival: Apr 10, 2030 11:15
Passenger: Casey Adams`;
  const [booking] = await parseConfirmation(raw, "paste");
  expect(booking.details?.segments?.map((s) => s.passengers)).toEqual([
    ["Jordan Lee"],
    ["Casey Adams"],
  ]);
  const [partial] = await parseConfirmation(
    raw.replace("Passenger: Casey Adams", ""),
    "paste",
  );
  expect(partial.details?.segments?.map((s) => s.passengers)).toEqual([
    ["Jordan Lee"],
    undefined,
  ]);
});

test("international labels retain names, dates and explicit currency without guessing numeric date order", async () => {
  const [hotel] = await parseConfirmation(
    `Hôtel: Hôtel de la Gare
Numéro de réservation: HOTEL3
Arrivée: 3 avril 2030 15:00
Départ: 8 avril 2030 10:00
Prix total: 300 EUR`,
    "paste",
  );
  expect(hotel).toMatchObject({
    name: "Hôtel de la Gare",
    reference: "HOTEL3",
    date: "2030-04-03",
    details: {
      checkout: "2030-04-08",
      arrival_time: "15:00",
      departure_time: "10:00",
      total: "300 EUR",
    },
  });
  const [flight] = await parseConfirmation(
    `Confirmación de reserva
Código de reserva: TRAV12
Vuelo: AA211 LAX → JFK
Salida: 3 de mayo de 2030 15:00
Llegada: 4 de mayo de 2030 00:10
Pasajero: Inés Ruiz`,
    "paste",
  );
  expect(flight).toMatchObject({
    kind: "Flight",
    reference: "TRAV12",
    details: {
      segments: [
        {
          origin: "LAX",
          destination: "JFK",
          departure_date: "2030-05-03",
          arrival_date: "2030-05-04",
          departure_time: "15:00",
          arrival_time: "00:10",
          passengers: ["Inés Ruiz"],
        },
      ],
    },
  });
  const [unknown] = await parseConfirmation(
    "Hotel confirmation\nHotel: Garden House\nReference number: AB1239\nCheck-in: 03/04/2030\nConfirmation code: AB1239",
    "paste",
  );
  expect(unknown.date).toBe("");
});
