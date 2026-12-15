// Interpret explicitly labelled dates. Never guess which part of 05/06 is
// the day. Keep vendor spelling in property, street and passenger names.
const months = [
  ["enero", "janvier", "januar"],
  ["febrero", "février", "februar"],
  ["marzo", "mars", "märz"],
  ["abril", "avril", "april"],
  ["mayo", "mai"],
  ["junio", "juin", "juni"],
  ["julio", "juillet", "juli"],
  ["agosto", "août", "august"],
  ["septiembre", "septembre", "september"],
  ["octubre", "octobre", "oktober"],
  ["noviembre", "novembre", "november"],
  ["diciembre", "décembre", "dezember"],
];

const labels: [RegExp, string][] = [
  [/^(?:hotel|hôtel|alojamiento|hébergement|unterkunft)$/i, "Hotel"],
  [
    /^(?:entrada|fecha de entrada|arrivée|date d’arrivée|anreise)$/i,
    "Check-in",
  ],
  [/^(?:salida|fecha de salida|départ|date de départ|abreise)$/i, "Check-out"],
  [
    /^(?:código de (?:reserva|confirmación)|número de reserva|numéro de réservation|référence de réservation|buchungsnummer)$/i,
    "Booking reference",
  ],
  [/^(?:dirección|adresse|anschrift)$/i, "Address"],
  [/^(?:huéspedes|voyageurs|gäste)$/i, "Guests"],
  [/^(?:precio total|importe total|prix total|gesamtpreis)$/i, "Total paid"],
  [/^(?:pasajeros?|passagers?|fluggast)$/i, "Passenger"],
  [/^(?:vuelo|vol|flug)$/i, "Flight"],
];

export function normalizedConfirmation(input: string) {
  const flight = /\b(?:vuelo|vol|flug)[\s:]+[A-Z0-9]{2} ?\d{1,4}\b/i.test(
    input,
  );
  return input
    .replace(/\r\n?/g, "\n")
    .replace(
      /^[ \t]*([\p{L} ’]{3,35})[ \t]*[:：]/gmu,
      (original, field: string) => {
        const key = field.trim();
        if (flight && /^(?:salida|départ|abflug)$/i.test(key))
          return "Departure:";
        if (flight && /^(?:llegada|arrivée|ankunft)$/i.test(key))
          return "Arrival:";
        const match = labels.find(([test]) => test.test(key));
        return match ? match[1] + ":" : original;
      },
    )
    .replace(
      /\b(\d{1,2})\.? (?:de )?(\p{L}+) (?:de )?(\d{4})\b/giu,
      (original, day: string, name: string, year: string) => {
        const month = months.findIndex((list) =>
          list.includes(name.toLowerCase()),
        );
        return month < 0
          ? original
          : [
              year,
              String(month + 1).padStart(2, "0"),
              day.padStart(2, "0"),
            ].join("-");
      },
    );
}

// Prefer independent forwarded messages, then explicit confirmation headings.
// Don't split when a provider repeats a locator in the HTML and text versions.
export function confirmationParts(input: string) {
  const parts = input
    .split(
      /^\s*(?:-{2,}\s*(?:forwarded message|original message)\s*-{2,}|begin forwarded message:|[-=]{4,})\s*$/gim,
    )
    .filter((p) => p.trim());
  if (
    parts.length > 1 &&
    parts.every((p) =>
      /\b(?:PNR|record locator|confirmation|booking|reservation|check[ -]?in)\b/i.test(
        p,
      ),
    )
  )
    return parts;
  const headers = input.split(
    /(?=^[ \t]*(?:flight|hotel|airbnb|restaurant|activity) (?:booking |reservation )?confirmation\b)/gim,
  );
  if (
    headers.length > 1 &&
    headers.every((p) =>
      /\b(?:PNR|record locator|confirmation code|check[ -]?in|booking reference)\b/i.test(
        p,
      ),
    )
  )
    return headers;
  const codes = [
    ...input.matchAll(
      /^[ \t]*(?:confirmation (?:code|number)|booking reference|record locator|PNR)[: #]+([A-Z0-9-]{5,24})\b/gim,
    ),
  ];
  if (new Set(codes.map((m) => m[1].toUpperCase())).size > 1) {
    const tickets = codes.map((m, i) =>
      input.slice(i ? m.index : 0, codes[i + 1]?.index),
    );
    if (
      tickets.every((p) =>
        /\b(?:[A-Z0-9]{2} ?\d{1,4}|check[ -]?in|restaurant|reservation date)\b/.test(
          p,
        ),
      )
    )
      return tickets;
  }
  return [input];
}
