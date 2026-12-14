// Synthetic confirmations. Each independently supplied duration is checked
// against both ISO offsets and the IANA data inherited by Node's Intl.
export const airports = {
  LAX: "America/Los_Angeles",
  SFO: "America/Los_Angeles",
  NRT: "Asia/Tokyo",
  HND: "Asia/Tokyo",
  KIX: "Asia/Tokyo",
  JFK: "America/New_York",
  LHR: "Europe/London",
  CDG: "Europe/Paris",
  SIN: "Asia/Singapore",
  HNL: "Pacific/Honolulu",
  AKL: "Pacific/Auckland",
  ICN: "Asia/Seoul",
  SGN: "Asia/Ho_Chi_Minh",
};

type Airport = keyof typeof airports;
function leg(
  origin: Airport,
  destination: Airport,
  start: string,
  end: string,
  minutes: number,
  airline: string,
  number: string,
) {
  return { origin, destination, start, end, minutes, airline, number };
}
export type Leg = ReturnType<typeof leg>;
export const matrix = [
  leg(
    "LAX",
    "HND",
    "2028-01-31T11:00-08:00",
    "2028-02-01T16:30+09:00",
    750,
    "United Airlines",
    "UA911",
  ),
  leg(
    "HND",
    "LAX",
    "2028-02-02T00:15+09:00",
    "2028-02-01T17:00-08:00",
    585,
    "All Nippon Airways",
    "NH912",
  ),
  leg(
    "LAX",
    "JFK",
    "2028-03-11T23:40-08:00",
    "2028-03-12T09:00-04:00",
    320,
    "Delta Air Lines",
    "DL913",
  ),
  leg(
    "JFK",
    "LHR",
    "2027-12-31T20:30-05:00",
    "2028-01-01T08:10+00:00",
    400,
    "British Airways",
    "BA914",
  ),
  leg(
    "LHR",
    "CDG",
    "2028-02-28T22:55+00:00",
    "2028-02-29T00:55+01:00",
    60,
    "Air France",
    "AF915",
  ),
  leg(
    "SFO",
    "SIN",
    "2028-02-28T22:40-08:00",
    "2028-03-01T07:50+08:00",
    1030,
    "Singapore Airlines",
    "SQ916",
  ),
  leg(
    "LAX",
    "HNL",
    "2028-11-05T01:30-07:00",
    "2028-11-05T04:20-10:00",
    350,
    "Hawaiian Airlines",
    "HA917",
  ),
  leg(
    "HNL",
    "AKL",
    "2028-11-05T22:00-10:00",
    "2028-11-07T06:20+13:00",
    560,
    "Air New Zealand",
    "NZ918",
  ),
  leg(
    "ICN",
    "SGN",
    "2028-05-30T19:20+09:00",
    "2028-05-30T22:50+07:00",
    330,
    "Korean Air",
    "KE919",
  ),
];

export const japan = [
  leg(
    "LAX",
    "NRT",
    "2028-02-24T10:00-08:00",
    "2028-02-25T14:15+09:00",
    675,
    "United Airlines",
    "UA401",
  ),
  leg(
    "KIX",
    "SFO",
    "2028-03-02T16:40+09:00",
    "2028-03-02T09:30-08:00",
    590,
    "Japan Airlines",
    "JL402",
  ),
];

export const layovers = [
  leg(
    "LAX",
    "JFK",
    "2027-12-31T08:00-08:00",
    "2027-12-31T16:15-05:00",
    315,
    "American Airlines",
    "AA913",
  ),
  matrix[3],
  leg(
    "LHR",
    "CDG",
    "2028-01-04T13:00+00:00",
    "2028-01-04T15:20+01:00",
    80,
    "Air France",
    "AF915",
  ),
];

export function confirmation(legs: Leg[], code: string, seat = "24A") {
  return {
    "@type": "FlightReservation",
    reservationStatus: "ReservationConfirmed",
    reservationNumber: code,
    airplaneSeatClass: "Economy",
    airplaneSeat: seat,
    reservationFor: legs.map((l) => ({
      "@type": "Flight",
      airline: { name: l.airline, iataCode: l.number.slice(0, 2) },
      flightNumber: l.number.slice(2),
      departureAirport: { iataCode: l.origin },
      departureTime: l.start,
      arrivalAirport: { iataCode: l.destination },
      arrivalTime: l.end,
    })),
  };
}
