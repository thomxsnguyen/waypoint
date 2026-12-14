import { expect, test } from "@playwright/test";
import { sameBooking } from "../lib/gmail";
import { mixedSites, staySites } from "../lib/stay-sites";
import { providerQuery, staySender } from "../lib/stay-providers";
import { officialBooking } from "../lib/booking-details";

test("each stay directory domain has a unique sender and a searchable name", () => {
  const domains = new Set<string>();
  for (const sites of [staySites, mixedSites]) {
    for (const [domain, name] of sites) {
      expect(domain).toMatch(/^[a-z0-9.-]+\.[a-z]{2,}$/);
      expect(domains.has(domain)).toBe(false);
      domains.add(domain);
      expect(
        staySender(`Travel <notify@updates.${domain.toUpperCase()}>`),
      ).toEqual({
        name,
        specialist: sites === staySites,
      });
      expect(providerQuery(name)).toContain("from:" + domain);
    }
  }
  expect(domains.size).toBe(269);
});

test("brand names are search hints and never grant access to arbitrary links", () => {
  expect(providerQuery("homeaway")).toContain("from:vrbo.com");
  expect(providerQuery("TravelPerk")).toContain("from:perk.com");
  expect(providerQuery("Hampton Inn")).toBe('"Hampton Inn"');
  expect(providerQuery("TOKYO234")).toBeUndefined();
  expect(providerQuery("Kyoto from:someone")).toBeUndefined();
  expect(staySender("no-reply@carsandstays.delta.com")?.name).toBe(
    "Delta Stays",
  );
  for (const sender of [
    "Hipcamp <notify@hipcamp.com.invalid>",
    "host@fakehipcamp.com",
    "bookings@google.com",
    "offers@kayak.com",
  ])
    expect(staySender(sender)).toBeUndefined();
  expect(officialBooking("https://chase.com/trips/12345")).toBeUndefined();
});

test("different providers can confirm different stays with the same subject and date", () => {
  const reservation = {
    kind: "Hotel",
    date: "2027-01-05",
    reference: "",
    name: "Your reservation is confirmed",
    details: { provider: "Hilton" },
  };
  const other = { ...reservation, details: { provider: "Hipcamp" } };
  expect(sameBooking(reservation, other)).toBe(false);
  expect(sameBooking(reservation, { ...reservation })).toBe(true);
  expect(
    sameBooking(
      { ...reservation, reference: "ABC-123" },
      { ...other, reference: "abc123" },
    ),
  ).toBe(true);
});
