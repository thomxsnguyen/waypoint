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

export function suggestDestination(
  message: string,
  names: Map<string, string>,
) {
  // Only replace the destination span. Dates, origins and other details
  // stay exactly as the traveler typed them.
  const match = message.match(
    /^(.*?\b(?:trip to|go to|going to|travel to|travell?ing to|visit|visiting|fly to|plan an?(?= .+ trip\b)|from [\p{L} .'-]+ to)\s+)?([\p{L}][\p{L} ’'-]*?)(?=\s+(?:for|with|from|on|in|next|this|starting|tomorrow|today|during|departing|solo|trip)\b|[,!?.;\n]|$)/iu,
  );
  if (!match) return;
  const original = match[2].trim();
  const key = normalize(original);
  if (
    key.length < 4 ||
    key.length > 48 ||
    names.has(key) ||
    /^(city|snow|cold|quiet|relax|food|skiing|hiking)$/.test(key) ||
    /\b(beach|mountains?|warm|island|anywhere|somewhere|undecided|unsure|unknown|maybe|idk|sure)\b/.test(
      key,
    )
  )
    return;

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
  if (!suggestion) return;
  const start = match[1]?.length ?? 0;
  return {
    original,
    suggestion,
    corrected:
      message.slice(0, start) +
      suggestion +
      message.slice(start + original.length),
  };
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
