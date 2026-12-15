export type Trip = {
  role?: "owner" | "editor" | "viewer";
  shared?: boolean;
  live_revision?: number;
  places_revision?: number;
  id: string;
  name: string;
  destination: string;
  start_date: string;
  end_date: string;
  timezone: string;
  description: string;
};
export type TripInput = Omit<
  Trip,
  "id" | "role" | "shared" | "live_revision" | "places_revision"
>;
export type Place = {
  photo?: { name: string; authors: { name: string; url: string }[] };
  rating?: number;
  user_rating_count?: number;
  provider: string;
  provider_place_id: string;
  name: string;
  address: string;
  location: { lat: number; lng: number } | null;
  external_url: string;
  attributions: { name: string; url: string }[];
};
export type SavedPlace = {
  id: string;
  trip_id: string;
  provider_place_id: string;
  notes: string;
  details: Place | null;
  unavailable: boolean;
};
export type Activity = {
  revision: number;
  id: string;
  day_id: string;
  name: string;
  saved_place_id: string;
  start_time: string | null;
  duration_minutes: number;
  notes: string;
  position: number;
};
export type Day = {
  revision: number;
  id: string;
  date: string;
  activities: Activity[];
};
export type ActivityInput = Pick<
  Activity,
  "name" | "saved_place_id" | "start_time" | "duration_minutes" | "notes"
>;

// Dates and times are local to each airport, never the trip time zone.
export type FlightSegment = {
  origin: string;
  destination: string;
  airline?: string;
  flight_number?: string;
  departure_date?: string;
  departure_time?: string;
  arrival_date?: string;
  arrival_time?: string;
  cabin?: string;
  seat?: string;
  passengers?: string[];
  departure_offset?: string;
  arrival_offset?: string;
};

export type Organizer = {
  revision: number;
  budget: number;
  expenses: {
    name: string;
    category: string;
    cents: number;
    reservation_id?: string;
    travelers?: string[];
  }[];
  reservations: {
    id?: string;
    inferred?: boolean;
    source_hash?: string;
    source?: "paste" | "file";
    status?: "cancelled";
    details?: {
      segments?: FlightSegment[];
      passengers?: string[];
      provider?: string;
      checkout?: string;
      arrival_time?: string;
      departure_time?: string;
      address?: string;
      guests?: string;
      total?: string;
      url?: string;
    };
    name: string;
    kind: string;
    date: string;
    reference: string;
  }[];
  packing: { name: string; packed: boolean }[];
  destinations: string[];
};
