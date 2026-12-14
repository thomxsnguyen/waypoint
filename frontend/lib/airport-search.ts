// airport-cities.json is a local index of OurAirports airports.csv (public
// domain, https://ourairports.com/data/). Scheduled service, grouped by the
// normalized municipality before any comma or parenthesis. Some airports
// serve a different metro area than their municipality.
const metro = new Map<string, string[]>([
  ["tokyo", ["NRT"]],
  ["new york", ["EWR"]],
  ["new york city", ["JFK", "LGA", "EWR"]],
  ["london", ["LTN"]],
  ["dallas", ["DFW"]],
  ["fort worth", ["DFW"]],
  ["washington", ["IAD"]],
  ["brussels", ["BRU"]],
  ["taipei", ["TPE"]],
  ["bali", ["DPS"]],
  ["venice", ["VCE"]],
  ["kyoto", ["KIX", "ITM"]],
]);

export async function airportCodes(places: string[]) {
  // Only load the directory for a destination search. City names never
  // leave the browser for a third-party airport lookup.
  const { default: directory } = await import("./airport-cities.json", {
    with: { type: "json" },
  });
  const index: Record<string, string[]> = directory;
  const codes = new Set<string>();
  for (const place of places) {
    const key = place
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    if (Object.hasOwn(index, key)) {
      for (const code of index[key]) codes.add(code);
    }
    for (const code of metro.get(key) ?? []) codes.add(code);
  }
  return Array.from(codes);
}
