import { createHash } from "node:crypto";
import {
  collectCandidates,
  ReviewHistory,
  type ReviewRow,
} from "../lib/booking-review";
import { parseConfirmation, sameBooking } from "../lib/gmail";
import { test, expect } from "./fixtures/test";

const flight = [
  "Flight confirmation",
  "Confirmation code: JET812",
  "UA811 LAX → HND",
  "Departure: Apr 9, 2030 10:05",
  "Arrival: Apr 10, 2030 15:00",
  "Passenger: Jordan Lee",
].join("\n");

test("a boarding pass without a code must not attach a different passenger to the same flight", async () => {
  const pass = flight.replace(
    "Flight confirmation\nConfirmation code: JET812",
    "Your boarding pass",
  );
  const [ticket] = await parseConfirmation(flight, "paste");
  const [other] = await parseConfirmation(
    pass.replace("Jordan Lee", "Daisy West"),
    "paste",
  );
  const [same] = await parseConfirmation(pass, "paste");
  expect(other.reference).toBe("");
  expect(sameBooking(ticket, other)).toBe(false);
  expect(sameBooking(other, ticket)).toBe(false);
  expect(sameBooking(ticket, same)).toBe(true);
  const rows: ReviewRow[] = [];
  collectCandidates(rows, [], [ticket, other, same], new ReviewHistory());
  expect(rows.map((r) => r.details?.segments?.[0].passengers)).toEqual([
    ["Jordan Lee"],
    ["Daisy West"],
  ]);
  const pending: ReviewRow[] = [];
  collectCandidates(pending, [ticket], [other, same], new ReviewHistory());
  expect(pending).toMatchObject([
    { details: { segments: [{ passengers: ["Daisy West"] }] } },
  ]);
});

test("a flight and a hotel sharing a package locator remain separately selectable on reimport", async () => {
  const bundle = [
    flight,
    "Hotel confirmation",
    "Hotel: Garden House",
    "Confirmation code: JET812",
    "Check-in: Apr 10, 2030",
    "Check-out: Apr 12, 2030",
  ].join("\n");
  const items = await parseConfirmation(bundle, "paste");
  expect(items.map((r) => [r.kind, r.reference])).toEqual([
    ["Flight", "JET812"],
    ["Hotel", "JET812"],
  ]);
  const [ticket, hotel] = items;
  const digest = (str: string) =>
    createHash("sha256").update(str).digest("hex");
  const oldHash = digest(digest("confirmation/" + bundle) + "/JET812");
  expect(ticket.source_hash).toBe(oldHash);
  expect(hotel.source_hash).not.toBe(oldHash);
  const rows: ReviewRow[] = [];
  collectCandidates(rows, [], items, new ReviewHistory());
  expect(rows).toHaveLength(2);
  const again = await parseConfirmation(bundle, "paste");
  const pending: ReviewRow[] = [];
  collectCandidates(
    pending,
    [{ ...hotel, source_hash: oldHash }],
    again,
    new ReviewHistory(),
  );
  expect(pending).toMatchObject([{ kind: "Flight" }]);
  const replay: ReviewRow[] = [];
  collectCandidates(replay, items, again, new ReviewHistory());
  expect(replay).toEqual([]);
});
