// Hand-authored examples, not copies of vendor templates. No production
// imports: expected names, routes and local times are independent of Waypoint.
export type Message = {
  id: string;
  sender: string;
  subject: string;
  body: string;
  filename?: string;
  corrupt?: boolean;
};

export type Fields = Record<string, string>;
export type Sample = Message & {
  provider: string;
  format: string;
  expected: Fields;
};

type Airline = [string, string, string, string, string];
const airlines: Airline[] = [
  ["American Airlines", "aa.com", "AA", "DFW", "MIA"],
  ["Delta Air Lines", "delta.com", "DL", "SEA", "SLC"],
  ["United Airlines", "united.com", "UA", "SFO", "DEN"],
  ["Southwest Airlines", "southwest.com", "WN", "PHX", "OAK"],
  ["Alaska Airlines", "alaskaair.com", "AS", "PDX", "SEA"],
  ["JetBlue", "jetblue.com", "B6", "BOS", "JFK"],
  ["Spirit Airlines", "spirit.com", "NK", "MCO", "FLL"],
  ["Frontier Airlines", "flyfrontier.com", "F9", "DEN", "LAS"],
  ["Hawaiian Airlines", "hawaiianairlines.com", "HA", "HNL", "OGG"],
  ["Air Canada", "aircanada.com", "AC", "YVR", "YYC"],
  ["British Airways", "britishairways.com", "BA", "LHR", "CDG"],
  ["Lufthansa", "lufthansa.com", "LH", "FRA", "MUC"],
  ["Air France", "airfrance.com", "AF", "CDG", "NCE"],
  ["KLM", "klm.com", "KL", "AMS", "FRA"],
  ["Emirates", "emirates.com", "EK", "DXB", "MCT"],
  ["Qatar Airways", "qatarairways.com", "QR", "DOH", "DXB"],
  ["Singapore Airlines", "singaporeair.com", "SQ", "SIN", "KUL"],
  ["Japan Airlines", "jal.co.jp", "JL", "HND", "ITM"],
  ["All Nippon Airways", "ana.co.jp", "NH", "NRT", "KIX"],
  ["Korean Air", "koreanair.com", "KE", "GMP", "CJU"],
  ["Asiana Airlines", "flyasiana.com", "OZ", "ICN", "FUK"],
  ["Vietnam Airlines", "vietnamairlines.com", "VN", "SGN", "DAD"],
  ["EVA Air", "evaair.com", "BR", "TPE", "HKG"],
  ["China Airlines", "china-airlines.com", "CI", "TPE", "OKA"],
  ["Cathay Pacific", "cathaypacific.com", "CX", "HKG", "TPE"],
  ["Turkish Airlines", "turkishairlines.com", "TK", "IST", "AYT"],
  ["Qantas", "qantas.com", "QF", "SYD", "MEL"],
  ["Ryanair", "ryanair.com", "FR", "DUB", "STN"],
  ["easyJet", "easyjet.com", "U2", "LGW", "AMS"],
  ["AirAsia", "airasia.com", "AK", "KUL", "SIN"],
  ["VietJet Air", "vietjetair.com", "VJ", "HAN", "DAD"],
];

const agencies = [
  ["Expedia", "expedia.com"],
  ["Booking.com", "booking.com"],
  ["Priceline", "priceline.com"],
  ["Trip.com", "trip.com"],
  ["Agoda", "agoda.com"],
  ["Travelocity", "travelocity.com"],
  ["Orbitz", "orbitz.com"],
  ["CheapOair", "cheapoair.com"],
  ["Kiwi.com", "kiwi.com"],
  ["Hopper", "hopper.com"],
  ["Chase Travel", "chasetravel.com"],
  ["American Express Travel", "americanexpress.com"],
  ["Capital One Travel", "capitalonetravel.com"],
  ["Citi Travel", "cititravel.com"],
  ["Costco Travel", "costcotravel.com"],
];

function ticket(
  n: number,
  [airline, host, code, origin, destination]: Airline,
  [provider, domain] = [airline, host],
): Sample {
  const number = String(301 + n);
  const reference = "K" + (10423 + n);
  const subject = "Your flight itinerary • " + provider;
  const flight = code + number;
  // Rotate sender display names, routes and formats. Agency cases separate
  // the ticketing agency from the marketed carrier and codeshare operator.
  const templates = [
    [
      "text",
      `Record locator: ${reference}
${code} ${number} • ${origin} to ${destination}
Depart: Jan 6, 2027 9:05 AM
Arrive: Jan 6, 2027 10:40 AM
Cabin: Economy
Seat: 12D`,
    ],
    [
      "table",
      `<h1>${provider}</h1><p>Booking reference: ${reference}</p>
<table><tr><td>${flight}</td><td>${origin} → ${destination}</td></tr>
<tr><td>Departure</td><td>06 Jan 2027 09:05</td></tr>
<tr><td>Arrival</td><td>06 Jan 2027 10:40</td></tr></table>
<p>Class: Economy</p><p>Seat assignment: 12D</p>`,
    ],
    [
      "compact",
      `PNR: ${reference}
2027-01-06 | ${flight} | ${origin} - ${destination}
09:05 – 10:40 2027-01-06 | Seat #12D | Cabin: Economy`,
    ],
    [
      "JSON-LD",
      `<p>ご予約ありがとうございます。お座席 12D</p>
<script type="application/ld+json">${JSON.stringify({
        "@type": "FlightReservation",
        reservationStatus: "https://schema.org/ReservationConfirmed",
        reservationNumber: reference,
        airplaneSeat: "12D",
        airplaneSeatClass: "Economy",
        reservationFor: {
          "@type": "Flight",
          airline: { name: airline, iataCode: code },
          flightNumber: number,
          departureAirport: { iataCode: origin },
          arrivalAirport: { iataCode: destination },
          departureTime: "2027-01-06T09:05:00",
          arrivalTime: "2027-01-06T10:40:00",
        },
      })}</script>`,
    ],
  ];
  const [format, body] = templates[n % templates.length];
  return {
    id: "flight-" + n,
    sender: `${provider} <tickets@notify.${domain}>`,
    subject,
    format,
    provider,
    body:
      body +
      (n === 32 ? "\nOperated by SkyWest Airlines. Search via Kayak." : ""),
    expected: {
      kind: "Flight",
      provider,
      reference,
      date: "2027-01-06",
      origin,
      destination,
      airline,
      flight_number: flight,
      departure_date: "2027-01-06",
      departure_time: "09:05",
      arrival_date: "2027-01-06",
      arrival_time: "10:40",
      seat: "12D",
      cabin: "Economy",
    },
  };
}

export const direct = airlines.map((carrier, i) => ticket(i, carrier));
export const platforms = agencies.map((agency, i) =>
  ticket(32 + i, airlines[i], agency),
);

const stays = [
  ["Airbnb", "airbnb.com", "Cedar Cabin"],
  ["Booking.com", "booking.com", "Linden Motel"],
  ["Agoda", "agoda.com", "Morning Homestay"],
  ["Expedia", "expedia.com", "Seaside Resort"],
  ["Hotels.com", "hotels.com", "Maple Hotel"],
  ["Vrbo", "vrbo.com", "Boulder Vacation Rental"],
  ["Trip.com", "trip.com", "Quay Serviced Apartments"],
  ["Priceline", "priceline.com", "North Extended Stay"],
  ["Hostelworld", "hostelworld.com", "Railway Hostel"],
  ["Chase Travel", "travel.chase", "Garden Villa"],
  ["Capital One Travel", "capitalonetravel.com", "Harbor Guesthouse"],
  ["American Express Travel", "americanexpress.com", "Elm Bed and Breakfast"],
  ["Marriott", "marriott.com", "Marriott Central • Two rooms"],
  ["Hilton", "hilton.com", "Hilton Bay"],
  ["Hyatt", "hyatt.com", "Hyatt Hill"],
  ["IHG", "ihg.com", "Orange Apartments"],
  ["Wyndham", "wyndhamhotels.com", "Dune Camping"],
  ["Accor", "all.accor.com", "Beach Glamping"],
  ["Direct hotel", "lodge.example.test", "Juniper Lodge"],
];

export const rooms: Sample[] = stays.map(([provider, domain, label], n) => {
  const [name, room] = label.split(" • ");
  const reference = "W" + (20800 + n);
  const [start, end] = [
    ["January 7, 2027", "January 9, 2027"],
    ["2027-01-07", "2027-01-09"],
    ["7 Jan 2027", "9 Jan 2027"],
  ][n % 3];
  const address = 100 + n + " Example Road, San Diego, CA 92101";
  const total = [
    "USD 412.00",
    "€321,10",
    "CAD 840.00",
    "£500",
    "AUD 710",
    "JPY 45,000",
  ][n % 6];
  const fields = [
    ["Property name", name],
    ["Confirmation number", reference],
    ["Check-in", start + " at 3:30 PM"],
    ["Check-out", end + " at 11:00 AM"],
    ["Property address", address],
    ["Guests", "4"],
    ["Total price", total],
  ];
  const html = n % 2;
  const body = html
    ? "<table>" +
      fields.map(([k, v]) => `<tr><th>${k}:</th><td>${v}</td></tr>`).join("") +
      "</table>"
    : fields.map((pair) => pair.join(": ")).join("\n");
  return {
    id: "stay-" + n,
    sender: `${provider} <reservations@updates.${domain}>`,
    subject: "Your stay is confirmed • " + name,
    format: html ? "table" : "text",
    provider,
    body: body + (room ? "\nRooms: 2. Room type: Queen." : ""),
    expected: {
      kind: n === 0 ? "Airbnb" : "Hotel",
      name,
      provider: n === 18 ? "" : provider,
      reference,
      date: "2027-01-07",
      checkout: "2027-01-09",
      arrival_time: "3:30 PM",
      departure_time: "11:00 AM",
      address,
      guests: "4",
      total,
    },
  };
});
