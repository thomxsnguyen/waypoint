import { expect, test } from "@playwright/test";
import { extractFlight } from "../lib/flight-details";

const outbound = {
  "@type": "FlightReservation",
  reservationNumber: "PA55XY",
  reservationStatus: "https://schema.org/Confirmed",
  airplaneSeat: "33K",
  airplaneSeatClass: { name: "Economy" },
  reservationFor: {
    "@type": "Flight",
    flightNumber: "845",
    airline: { name: "United Airlines", iataCode: "UA" },
    departureAirport: { iataCode: "sfo" },
    departureTime: "2027-04-03T22:30:00-07:00",
    arrivalAirport: { iataCode: "HND" },
    arrivalTime: "2027-04-05T04:10:00+09:00",
  },
};
const inbound = {
  "@type": "FlightReservation",
  reservationNumber: "PA55XY",
  reservationFor: {
    flightNumber: "UA846",
    provider: { name: "United Airlines", iataCode: "UA" },
    departureAirport: { iataCode: "HND" },
    departureTime: "2027-04-11T01:30:00+09:00",
    arrivalAirport: { iataCode: "SFO" },
    arrivalTime: "2027-04-10T18:40:00-07:00",
  },
};

test("a structured round trip preserves both airport clocks across the date line", () => {
  const result = extractFlight("UA 455 SEA → DEN. Depart 5 PM", [
    "{malformed",
    JSON.stringify([outbound, inbound]),
    JSON.stringify({ "@graph": [outbound] }),
  ]);
  expect(result).toEqual({
    reference: "PA55XY",
    segments: [
      {
        origin: "SFO",
        destination: "HND",
        departure_date: "2027-04-03",
        departure_time: "22:30",
        departure_offset: "-07:00",
        arrival_date: "2027-04-05",
        arrival_time: "04:10",
        arrival_offset: "+09:00",
        airline: "United Airlines",
        flight_number: "UA845",
        seat: "33K",
        cabin: "Economy",
      },
      {
        origin: "HND",
        destination: "SFO",
        departure_date: "2027-04-11",
        departure_time: "01:30",
        departure_offset: "+09:00",
        arrival_date: "2027-04-10",
        arrival_time: "18:40",
        arrival_offset: "-07:00",
        airline: "United Airlines",
        flight_number: "UA846",
      },
    ],
  });
});

test("skip cancelled or pending reservations and avoid mixing booking codes", () => {
  for (const reservationStatus of [
    "ReservationCancelled",
    "Pending",
    "https://schema.org/ReservationHold",
  ]) {
    const result = extractFlight("UA 123 LAX → NRT. Departure 10:30", [
      JSON.stringify({ ...outbound, reservationStatus }),
    ]);
    expect(result.excluded).toBe(true);
    expect(result.segments).toEqual([]);
  }
  const mixed = [outbound, { ...inbound, reservationNumber: "O7HERS" }];
  expect(extractFlight("", [JSON.stringify(mixed)]).segments).toEqual([]);
});

test("extract a connection from text and ignore the second MIME alternative", () => {
  const body = `United Airlines
Confirmation code: K8LM9P
UA 123 • Los Angeles (LAX) to Tokyo (NRT)
Depart: Jan 5, 2027 10:30 AM
Arrive: Jan 6, 2027 3:45 PM
Cabin: Economy Seat: 24A
NH800 NRT → KIX 6 Jan 2027 18:45 - 20:05`;
  const result = extractFlight(body + "\n" + body);
  expect(result.reference).toBe("K8LM9P");
  expect(result.segments).toEqual([
    {
      origin: "LAX",
      destination: "NRT",
      flight_number: "UA123",
      airline: "United Airlines",
      departure_date: "2027-01-05",
      arrival_date: "2027-01-06",
      departure_time: "10:30",
      arrival_time: "15:45",
      seat: "24A",
      cabin: "Economy",
    },
    {
      origin: "NRT",
      destination: "KIX",
      flight_number: "NH800",
      airline: "All Nippon Airways",
      departure_date: "2027-01-06",
      departure_time: "18:45",
      arrival_time: "20:05",
    },
  ]);
});

test("respect field labels even if the departure time is missing", () => {
  const result = extractFlight(
    "Flight DL 15 Depart LAX Jan 9, 2027 Arrive JFK Jan 10, 2027 12:05 AM",
  );
  expect(result.segments[0]).toMatchObject({
    origin: "LAX",
    destination: "JFK",
    departure_date: "2027-01-09",
    arrival_date: "2027-01-10",
    arrival_time: "00:05",
  });
  expect(result.segments[0].departure_time).toBeUndefined();
});

test("ignore ads, dates without flight evidence, malformed fields and invalid days", () => {
  for (const text of [
    "Price alert! UA 99 LAX to SFO on Jan 5, 2027. Book now",
    "Flight deals • FLY TO NYC for USD 150",
    "Reservation code: PA55XY, check-in Feb 3, 2027",
    "United Airlines. Confirmation: LAX123",
  ])
    expect(extractFlight(text).segments).toEqual([]);
  const invalid = {
    ...outbound,
    reservationFor: {
      ...outbound.reservationFor,
      departureTime: "2027-02-29T11:00",
    },
  };
  const segment = extractFlight("", [JSON.stringify(invalid)]).segments[0];
  expect(segment.departure_date).toBeUndefined();
  expect(segment.departure_time).toBeUndefined();
  expect(
    extractFlight("", [
      '{"@type":"FlightReservation","reservationFor":{"departureAirport":{"iataCode":23}}}',
    ]).segments,
  ).toEqual([]);
});

test("a subject followed by a carrier is not a reservation number", () => {
  const result = extractFlight(
    "Your flight confirmation\nUnited Airlines\nJan 20, 2027\nUA 15 LAX → NRT 9:00 pm - 11:30 am",
  );
  expect(result.reference).toBeUndefined();
  expect(result.segments[0]).toMatchObject({
    departure_date: "2027-01-20",
    departure_time: "21:00",
    arrival_time: "11:30",
  });
  expect(result.segments[0].arrival_date).toBeUndefined();
});

test("date headings do not leak into the previous flight's arrival", () => {
  const result = extractFlight(
    "Outbound: Jan 6, 2027 UA123 LAX to NRT 10:30am - 3:30pm\nReturn: Jan 14, 2027 UA124 NRT to LAX 6:10pm - 10:20am",
  );
  expect(result.segments).toHaveLength(2);
  expect(result.segments[0].arrival_date).toBeUndefined();
  expect(result.segments[1].departure_date).toBe("2027-01-14");
});

test("a flight with labeled endpoints needs no assumed carrier or flight number", () => {
  const result = extractFlight(
    "Your flight is confirmed\nRecord locator: UA4567\nDeparture: LAX 2027-02-01 14:05\nArrival: JFK 2027-02-01 22:15",
  );
  expect(result.segments).toEqual([
    {
      origin: "LAX",
      destination: "JFK",
      departure_date: "2027-02-01",
      departure_time: "14:05",
      arrival_date: "2027-02-01",
      arrival_time: "22:15",
    },
  ]);
});

test("recognize a carrier written in full in an itinerary", () => {
  const { segments } = extractFlight(
    "Flight confirmation\nDelta Air Lines Flight 426 SEA to JFK Feb 21, 2027 09:10 - 17:20",
  );
  expect(segments).toMatchObject([
    {
      flight_number: "DL426",
      airline: "Delta Air Lines",
      origin: "SEA",
      destination: "JFK",
      departure_date: "2027-02-21",
    },
  ]);
});
