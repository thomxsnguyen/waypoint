export const planKey = "waypoint.landing-plan.v1";
export type PlanBrief = {
  destination: string;
  origin: string;
  start: string;
  end: string;
  travelers: number;
  companion: string;
  timezone: string;
  suggested_start?: boolean;
  skip_origin?: boolean;
  skip_companion?: boolean;
};
export type PlanDraft = {
  brief: PlanBrief;
  preferences?: string;
  tripId?: string;
  requestId?: string;
  bookingsFirst?: boolean;
  budgetCents?: number;
};
export function tripLength(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}
export const cities: Record<string, string> = {
  "Kyoto, Japan": "Asia/Tokyo",
  "Mammoth Lakes, California": "America/Los_Angeles",
  "Tokyo, Japan": "Asia/Tokyo",
  "Lisbon, Portugal": "Europe/Lisbon",
  "Copenhagen, Denmark": "Europe/Copenhagen",
  "Mexico City, Mexico": "America/Mexico_City",
  "Paris, France": "Europe/Paris",
  "Seoul, South Korea": "Asia/Seoul",
  "New York, USA": "America/New_York",
  "Los Angeles, USA": "America/Los_Angeles",
  "Las Vegas, Nevada": "America/Los_Angeles",
  "San Francisco, USA": "America/Los_Angeles",
  "London, UK": "Europe/London",
  "Cape Town, South Africa": "Africa/Johannesburg",
  Singapore: "Asia/Singapore",
  "Rome, Italy": "Europe/Rome",
  "Melbourne, Australia": "Australia/Melbourne",
  "Marrakech, Morocco": "Africa/Casablanca",
  "Reykjavík, Iceland": "Atlantic/Reykjavik",
};
