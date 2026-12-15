import { expect, test } from "@playwright/test";
import { parseConfirmation } from "../lib/gmail";
import {
  collectCandidates,
  ReviewHistory,
  type ReviewRow,
} from "../lib/booking-review";
import { extractFlight } from "../lib/flight-details";

const ticket = `Your flight itinerary
Confirmation code: JET812
UA811 LAX → HND
Departure: Apr 9, 2030 10:05
Arrival: Apr 10, 2030 15:00
Passenger: Jordan Lee`;

test("a notice about one flight cannot cancel the return or hide the whole ticket", async () => {
  const [saved] = await parseConfirmation(
    ticket +
      "\nUA812 HND → LAX\nDeparture: Apr 14, 2030 17:00\nArrival: Apr 14, 2030 10:00",
    "file",
  );
  expect(saved.details?.segments).toHaveLength(2);
  const message = await parseConfirmation(
    "Flight UA811 cancelled\nConfirmation code: JET812",
    "paste",
  );
  const history = new ReviewHistory(),
    rows: ReviewRow[] = [];
  collectCandidates(rows, [{ ...saved, id: "existing" }], message, history);
  expect(rows).toEqual([]);
  expect(history.advisory).toContain("JET812");
  expect(history.cancelled.size).toBe(0);
  const item = {
    "@type": "FlightReservation",
    reservationNumber: "JET812",
    reservationStatus: "ReservationCancelled",
  };
  const mixed = extractFlight("", [
    JSON.stringify([
      item,
      { ...item, reservationStatus: "ReservationConfirmed" },
    ]),
  ]);
  expect(mixed.cancelled).toBe(false);
});

test("cancellation policies and benefits are not cancellations", async () => {
  for (const ending of [
    "free cancellation",
    "flexible cancellation",
    "a cancellation policy",
  ]) {
    const [booking] = await parseConfirmation(
      "Hotel booking confirmed with " +
        ending +
        "\nHotel: Pine House\nConfirmation code: ROOM71\nCheck-in: Apr 10, 2030\nCheck-out: Apr 13, 2030",
      "paste",
    );
    expect(booking).toMatchObject({
      kind: "Hotel",
      date: "2030-04-10",
      reference: "ROOM71",
    });
    expect(booking.change).toBeUndefined();
  }
});

test("a date change and older receipt produce one unsaved leg on the latest date", async () => {
  const [original] = await parseConfirmation(ticket, "paste");
  const [update] = await parseConfirmation(
    ticket
      .replace("Your flight itinerary", "Your flight was rescheduled")
      .replace("Apr 9", "Apr 11")
      .replace("Apr 10", "Apr 12"),
    "paste",
  );
  const history = new ReviewHistory(),
    rows: ReviewRow[] = [];
  collectCandidates(rows, [], [update], history);
  collectCandidates(rows, [], [original], history);
  expect(rows).toHaveLength(1);
  expect(rows[0].details?.segments).toMatchObject([
    { departure_date: "2030-04-11", arrival_date: "2030-04-12" },
  ]);
});
