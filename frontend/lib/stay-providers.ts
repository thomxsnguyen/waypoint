import { mixedSites, staySites } from "./stay-sites";

type Provider = { name: string; specialist: boolean };
const byDomain = new Map<string, Provider>([
  ["chasetravel.com", { name: "Chase Travel", specialist: false }],
  ["travel.chase", { name: "Chase Travel", specialist: false }],
]);
const byName = new Map<string, string>();
const names = new Set<string>();
const formerNames = new Set([
  "HomeAway",
  "TravelPerk",
  "Yanolja",
  "Hotel Engine",
]);
const normalize = (name: string) =>
  name.trim().toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");

for (const sites of [staySites, mixedSites]) {
  for (const [domain, name, ...aliases] of sites) {
    byDomain.set(domain, { name, specialist: sites === staySites });
    byName.set(domain, domain);
    byName.set(normalize(name), domain);
    names.add(name);
    for (const alias of aliases) {
      names.add(alias);
      // A former name can refer to the successor's mail. A sub-brand like
      // Hampton Inn must still match its own name, not every Hilton stay.
      byName.set(normalize(alias), formerNames.has(alias) ? domain : "");
    }
  }
}

export const providerNames = [...names].sort((a, b) =>
  a.localeCompare(b, "en"),
);

// Select the most specific domain first, e.g. Delta Stays before Delta.
// A display name or a domain embedded inside another hostname isn't a match.
export function staySender(from: string) {
  const mailbox = from.trim().match(/<([^<>]+)>$/)?.[1] ?? from.trim();
  const host = mailbox.match(/^[^\s@<>]+@([a-z0-9.-]+)$/i)?.[1];
  if (!host) return;
  const parts = host.toLowerCase().split(".");
  if (parts.some((part) => !part)) return;
  while (parts.length > 1) {
    const site = byDomain.get(parts.join("."));
    if (site) return site;
    parts.shift();
  }
}

// Only expand an exact directory name. Free-form destinations and codes
// still use Gmail's ordinary keyword search.
export function providerQuery(keyword: string) {
  const domain = byName.get(normalize(keyword));
  if (domain === undefined) return;
  const phrase = keyword.match(/[\p{L}\p{N}-]+/gu)?.join(" ");
  return domain ? `{from:${domain} "${phrase}"}` : `"${phrase}"`;
}
