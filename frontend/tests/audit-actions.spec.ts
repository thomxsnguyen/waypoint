import { test, expect } from "./fixtures/test";
import { base, create, headers, login, read, tokyo } from "./fixtures/traveler";
import type { Organizer } from "../lib/types";

// Any request missed by our HTTPS mocks must stay on the test machine.
// Firefox blocks even mocked navigations when its offline mode is enabled.
test.use({
  proxy: { server: "http://127.0.0.1:1", bypass: "localhost,127.0.0.1" },
});

test("declined read access, service recovery and a removed email leave the organizer untouched", async ({
  page,
}) => {
  const path = "/trips/" + (await create(page)).id;
  const messages: string[] = [];
  const logs: string[] = [];
  page.on("console", (entry) => logs.push(entry.text()));
  await page.route("https://accounts.google.com/gsi/client**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.google = window.google || {};
    window.google.accounts = { oauth2: { initTokenClient: options => ({
      requestAccessToken() {
        if(options.scope !== "https://www.googleapis.com/auth/gmail.readonly" || options.include_granted_scopes) throw Error("unexpected permission request");
        if(!window.asked) {
          window.asked = true;
          return options.callback({error:"access_denied",error_description:"SYNTHETIC_DESCRIPTION"});
        }
        options.callback({access_token:"SYNTHETIC_GRANT", expires_in:3600});
      }
    }) } };`,
    }),
  );
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    messages.push(id);
    if (messages.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: { message: "SYNTHETIC_FAILURE" } },
      });
    if (id === "messages")
      return route.fulfill({ json: { messages: [{ id: "removed" }] } });
    return route.fulfill({ status: 404, json: {} });
  });
  await login(page, path);
  const bookings = page.getByRole("region", { name: "Your bookings" });
  const before = await read(page, path + "/organizer");
  await bookings.getByRole("button", { name: "Import from Gmail" }).click();
  const connect = bookings.getByRole("button", { name: "Connect Gmail" });
  await connect.click();
  await expect(bookings.getByRole("status")).toContainText(
    "Gmail wasn’t connected",
  );
  await expect(bookings).not.toContainText("SYNTHETIC_");
  expect(messages).toEqual([]);
  await connect.click();
  await expect(bookings.getByRole("status")).toContainText(
    "No new travel bookings",
  );
  expect(messages).toEqual(["messages", "messages", "removed"]);
  await expect(bookings).not.toContainText("SYNTHETIC_");
  expect(logs.join(" ")).not.toContain("SYNTHETIC_");
  expect(await read(page, path + "/organizer")).toEqual(before);
});

test("all six supported carrier actions open only their lookup page and mixed carriers have no misleading shortcut", async ({
  page,
  context,
  browserName,
}) => {
  const carriers = [
    ["AA", "https://www.aa.com/reservations/findReservationAccess"],
    ["UA", "https://www.united.com/en/us/manageres/mytrips"],
    ["DL", "https://www.delta.com/my-trips/search"],
    ["WN", "https://www.southwest.com/air/manage-reservation/"],
    ["AS", "https://reservations.alaskaair.com/reservation"],
    ["B6", "https://www.jetblue.com/manage-trips"],
  ];
  // Intercept the actual new-tab navigation before any provider gets a request.
  await context.route(/^https:\/\//, (route) =>
    route.fulfill({ contentType: "text/plain", body: "Simulated lookup" }),
  );
  const path = "/trips/" + (await create(page)).id;
  const endpoint = path + "/organizer";
  const original: Organizer = await read(page, endpoint);
  const reservations = [
    ...carriers.map(([carrier]) => [carrier]),
    ["AA", "UA"],
  ].map((codes, i) => ({
    name: "Flight " + (i + 1),
    kind: "Flight",
    date: tokyo.start_date,
    reference: "PRIVATE" + i,
    details: {
      segments: codes.map((code, j) => ({
        origin: j ? "SFO" : "HND",
        destination: j ? "JFK" : "SFO",
        flight_number: code + "123",
        departure_date: tokyo.start_date,
      })),
    },
  }));
  const result = await page.request.put(base + endpoint, {
    headers,
    data: { ...original, reservations },
  });
  expect(result.status()).toBe(200);
  const saved: Organizer = await read(page, endpoint);
  await login(page, endpoint);
  // Wait for the Organizer read before leaving the page. WebKit can report
  // an interrupted initial fetch as an access error during navigation.
  await expect(
    page.getByRole("region", { name: "Reservations" }).getByRole("article"),
  ).toHaveCount(saved.reservations.length);
  for (const [index, booking] of saved.reservations.entries()) {
    await page.goto(path + "/bookings/" + booking.id);
    const card = page.getByRole("article");
    await expect(card).toContainText(booking.reference);
    const manage = card.getByRole("link", { name: "Manage flight" });
    if (index === carriers.length) {
      await expect(manage).toHaveCount(0);
      continue;
    }
    const url = carriers[index][1];
    await expect(manage).toHaveAttribute("href", url);
    await expect(manage).toHaveAttribute("rel", "noreferrer");
    if (browserName !== "firefox") await context.setOffline(true);
    const opened = page.waitForEvent("popup");
    await manage.click();
    const popup = await opened;
    await expect(popup).toHaveURL(url);
    await expect(popup.locator("body")).toContainText("Simulated lookup");
    await popup.close();
    if (browserName !== "firefox") await context.setOffline(false);
  }
  expect(await read(page, endpoint)).toEqual(saved);
});
