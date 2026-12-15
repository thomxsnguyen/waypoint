import { cities } from "./landing-plan";
import { travelCities, type City } from "./travel-cities";

// The city file omits regions, islands and smaller destinations. Include
// these in exact matching too so, for example, Maui never suggests Mali.
const otherDestinations = [
  "Bali, Santorini, Manarola, Mammoth, June Lake, Yosemite, Tahoe, Lake Tahoe",
  "Maui, Oahu, Kauai, Alps, England, Scotland, Wales, Northern Ireland, Korea",
  "Africa, Antarctica, Asia, Europe, North America, South America, Oceania",
  "Alabama, Alaska, Arizona, Arkansas, California, Colorado, Connecticut, Delaware",
  "Florida, Georgia, Hawaii, Idaho, Illinois, Indiana, Iowa, Kansas, Kentucky",
  "Louisiana, Maine, Maryland, Massachusetts, Michigan, Minnesota, Mississippi",
  "Missouri, Montana, Nebraska, Nevada, New Hampshire, New Jersey, New Mexico",
  "New York, North Carolina, North Dakota, Ohio, Oklahoma, Oregon, Pennsylvania",
  "Rhode Island, South Carolina, South Dakota, Tennessee, Texas, Utah, Vermont",
  "Virginia, Washington, West Virginia, Wisconsin, Wyoming",
].flatMap((line) => line.split(", "));

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[ -]+/g, " ");

// Suggest common short names before spell-checking. Each expansion is a
// choice, since the same shorthand can refer to more than one place.
const shortNames = new Map([
  ["mammoth", "Mammoth Lakes"],
  ["big bear", "Big Bear Lake"],
  ["vegas", "Las Vegas"],
  ["nyc", "New York City"],
  ["la", "Los Angeles"],
  ["sf", "San Francisco"],
  ["san fran", "San Francisco"],
  ["philly", "Philadelphia"],
  ["dc", "Washington, DC"],
]);

export function destinationNames(places: City[]) {
  const names = new Map<string, string>();
  const add = (name: string) => {
    const key = normalize(name);
    if (!names.has(key)) names.set(key, name);
  };
  // Prefer the planner's featured destinations, then the city's population
  // order in the bundled GeoNames data when two spellings are equally close.
  for (const name of Object.keys(cities)) add(name.split(",")[0]);
  for (const name of otherDestinations) add(name);
  if (typeof Intl.DisplayNames === "function") {
    const countries = new Intl.DisplayNames(["en"], { type: "region" });
    for (const code of new Set(places.map(([, code]) => code))) {
      if (/^[A-Z]{2}$/.test(code)) add(countries.of(code) ?? code);
    }
  }
  for (const [name] of places) add(name);
  return names;
}

// Count insertions, deletions, substitutions and adjacent swapped letters.
function distance(a: string, b: string, limit: number) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  let prior = row;
  for (let i = 1; i <= a.length; ++i) {
    const next = [i];
    let best = i;
    for (let j = 1; j <= b.length; ++j) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], prior[j - 2] + 1);
      best = Math.min(best, next[j]);
    }
    if (best > limit) return limit + 1;
    prior = row;
    row = next;
  }
  return row[b.length];
}

function closestSpelling(key: string, names: Map<string, string>) {
  let limit = key.length < 7 ? 1 : 2;
  let suggestion = "";
  for (const [candidate, label] of names) {
    if (Math.abs(key.length - candidate.length) > limit) continue;
    const edits = distance(key, candidate, limit);
    if (edits > limit) continue;
    suggestion = label;
    if (edits === 1) break;
    limit = 1;
  }
  return suggestion;
}

function possiblePlaces(key: string, names: Map<string, string>) {
  const expanded = shortNames.get(key);
  if (expanded) return [expanded];
  if (
    key.length < 4 ||
    key.length > 48 ||
    names.has(key) ||
    /^(city|snow|cold|quiet|relax|food|skiing|hiking)$/.test(key) ||
    /\b(beach|mountains?|warm|island|anywhere|somewhere|undecided|unsure|unknown|maybe|idk|sure)\b/.test(
      key,
    )
  )
    return [];

  // Look for completions of partial names such as "Los Ang" before applying edits.
  const matches: string[] = [];
  for (const [candidate, label] of names) {
    if (!candidate.startsWith(key) || !candidate.includes(" ")) continue;
    if (key.length < 5 && candidate[key.length] !== " ") continue;
    matches.push(label);
    if (matches.length === 3) break;
  }
  if (matches.length) return matches;
  const spelling = closestSpelling(key, names);
  return spelling ? [shortNames.get(normalize(spelling)) ?? spelling] : [];
}

export function knownDestination(message: string, names: Map<string, string>) {
  return names.get(normalize(message));
}

function destinationSpan(message: string) {
  // Only replace the destination span. Dates, origins and other details
  // stay exactly as the traveler typed them.
  const timedTrip = message.match(
    /^((?:please )?(?:plan|make|create)(?: me)? (?:an? )?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)[ -](?:days?|weeks?)\s+)([\p{L}][\p{L} ’'-]*?)\s+(?:trip|itinerary)\b/iu,
  );
  if (timedTrip)
    return { original: timedTrip[2].trim(), start: timedTrip[1].length };
  const match = message.match(
    /^(.*?\b(?:(?:things|what) to do in|trip to|go to|going to|travel to|travell?ing to|visit|visiting|fly to|maybe|how about|thinking (?:of|about)|plan an?(?= .+ trip\b)|from [\p{L} .'-]+ to)\s+)?([\p{L}][\p{L} ’'-]*?)(?=\s+(?:for|with|from|on|in|next|this|starting|tomorrow|today|during|departing|solo|trip|(?:just )?plan (?:it|everything))\b|[,!?.;\n]|$)/iu,
  );
  if (!match) return;
  const original = match[2].trim();
  return { original, start: match[1]?.length ?? 0 };
}

export function destinationInRequest(
  message: string,
  names: Map<string, string>,
) {
  const explicit = message.match(/^plan (.+?) for me[.!?]*$/i)?.[1];
  const span = destinationSpan(message);
  const place = knownDestination(explicit ?? span?.original ?? message, names);
  if (!place || !span) return place;
  // Keep a supplied region with the city. Paris, Texas must not be
  // resolved by using the featured timezone for Paris, France.
  const tail = message.slice(span.start + span.original.length);
  const region = tail
    .match(
      /^\s*,\s*([\p{L}][\p{L} ’'-]*?)(?=\s+(?:for|with|from|on|in|next|this|starting|tomorrow|today|during|departing|solo|trip|(?:just )?plan (?:it|everything))\b|[,!?.;\n]|$)/iu,
    )?.[1]
    .trim();
  if (
    region &&
    (/^[A-Z]{2,3}$/.test(region) || knownDestination(region, names))
  )
    return place + ", " + region;
  return place;
}

export async function destinationZone(destination: string) {
  if (Object.hasOwn(cities, destination)) return cities[destination];
  const featured = Object.entries(cities).find(
    ([city]) => city.split(",")[0] === destination,
  );
  if (featured) return featured[1];
  const places = await travelCities().catch(() => []);
  // A city name shared across zones needs clarification, not a guess.
  const zones = new Set(
    places.filter(([name]) => name === destination).map(([, , zone]) => zone),
  );
  if (zones.size === 1) return [...zones][0];
  if (typeof Intl.DisplayNames === "function") {
    const countries = new Intl.DisplayNames(["en"], { type: "region" });
    const code = [...new Set(places.map(([, c]) => c))].find(
      (c) => /^[A-Z]{2}$/.test(c) && countries.of(c) === destination,
    );
    if (code) {
      const countryZones = new Set(
        places.filter(([, c]) => c === code).map(([, , zone]) => zone),
      );
      if (countryZones.size === 1) return [...countryZones][0];
    }
  }
}

export function suggestDestination(
  message: string,
  names: Map<string, string>,
) {
  const span = destinationSpan(message);
  if (!span) return;
  const { original, start } = span;
  const key = normalize(original);
  const tail = message.slice(start + original.length);
  // Respect a qualifier the traveler already supplied, e.g. Mammoth, Arizona.
  if (shortNames.has(key) && /^\s*,\s*\p{L}/u.test(tail)) return;
  const choices = possiblePlaces(key, names).map((suggestion) => ({
    suggestion,
    corrected: message.slice(0, start) + suggestion + tail,
  }));
  if (choices.length) return { original, choices };
}

export const featuredNames = destinationNames([]);
let directory: Promise<Map<string, string>> | undefined;
export function loadDestinations() {
  directory ??= travelCities()
    .then(destinationNames)
    .catch(() => {
      directory = undefined;
      return featuredNames;
    });
  return directory;
}
