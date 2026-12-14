import { expect, test } from "@playwright/test";
import { pricelineFlight } from "../lib/priceline-flight";

const itinerary = `Fwd: Your Priceline itinerary for New York - Friday, July 17, 2026
Your flight to New York, Fri, Jul 17, 2026 - Wed, Jul 22, 2026
View Full Itinerary   Priceline Trip Number: 123456789
Flight Information   2 Round Trip Tickets
Seattle, WA   New York, NY • Fri July 17 8h 19m
SEA   DEN Seattle Intl Airport to Kennedy Intl Airport
Confirmation number: ABCDEF 08:50 AM - 10:14 AM
Nonstop • 1h 24m • Economy Class Alaska Airlines Flight 310 • Boeing 737-800
DEN
JFK Seattle Intl Airport to Kennedy Intl Airport
Confirmation number: ABCDEF 11:38 AM - 02:09 PM
Nonstop • 5h 31m • Economy Class Alaska Airlines Flight 311 • Boeing 737-800
New York, NY Seattle, WA • Wed July 22 5h 40m
JFK SEA Kennedy Intl Airport to Seattle Intl Airport
Confirmation number: ABCDEF 02:05 PM - 10:45 PM
Nonstop • 5h 40m • Economy Class Alaska Airlines Flight 312 • Boeing 737-800
Passengers and Tickets Numbers: private ticket details`;

test("Priceline associates each trailing flight number with its own leg", () => {
  const flight = pricelineFlight(itinerary + "\n" + itinerary);
  expect(flight?.reference).toBe("ABCDEF");
  expect(flight?.segments).toEqual([
    {
      origin: "SEA",
      destination: "DEN",
      airline: "Alaska Airlines",
      flight_number: "AS310",
      departure_date: "2026-07-17",
      departure_time: "08:50",
      arrival_time: "10:14",
      cabin: "Economy",
    },
    {
      origin: "DEN",
      destination: "JFK",
      airline: "Alaska Airlines",
      flight_number: "AS311",
      departure_date: "2026-07-17",
      departure_time: "11:38",
      arrival_time: "14:09",
      cabin: "Economy",
    },
    {
      origin: "JFK",
      destination: "SEA",
      airline: "Alaska Airlines",
      flight_number: "AS312",
      departure_date: "2026-07-22",
      departure_time: "14:05",
      arrival_time: "22:45",
      cabin: "Economy",
    },
  ]);
});

test("Priceline leaves missing and invalid travel dates open for review", () => {
  const text = itinerary
    .replace("Jul 17, 2026", "Jul 18, 2026")
    .replace("Jul 22, 2026", "Feb 29, 2026")
    .replace("July 22", "February 29");
  const flight = pricelineFlight(text);
  expect(flight?.segments.map((leg) => leg.departure_date)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  const ambiguous = itinerary.replace("Jul 22, 2026", "Jul 17, 2027");
  expect(
    pricelineFlight(ambiguous)?.segments[0].departure_date,
  ).toBeUndefined();
});

test("Priceline keeps malformed rows and unrelated confirmations separate", () => {
  const partial = itinerary.replace("Flight 310", "Flight pending");
  expect(
    pricelineFlight(partial)?.segments.map((s) => s.flight_number),
  ).toEqual(["AS311", "AS312"]);
  expect(
    pricelineFlight(itinerary.replace("ABCDEF", "OTHER2")),
  ).toBeUndefined();
  expect(
    pricelineFlight(itinerary.replaceAll("Priceline", "Other")),
  ).toBeUndefined();
});
