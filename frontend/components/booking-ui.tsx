import { stayDates } from "@/lib/booking-details";
import type { Organizer } from "@/lib/types";

// Stays start at arrival. Flights start at departure and can arrive a day later.
export function bookingSchedule(booking: Organizer["reservations"][number]) {
  const stay = booking.kind === "Hotel" || booking.kind === "Airbnb";
  const flight = booking.kind === "Flight";
  const dates = stayDates(booking);
  const details = booking.details;
  const startTime = flight ? details?.departure_time : details?.arrival_time;
  const endTime = flight ? details?.arrival_time : details?.departure_time;
  return {
    stay,
    dates,
    startTime,
    endTime,
    startLabel: stay
      ? "Check-in"
      : flight
        ? "Departure"
        : endTime
          ? "Start"
          : "Date",
    endLabel: stay ? "Check-out" : flight ? "Arrival" : "End",
    endDate: stay
      ? dates.end
      : details?.checkout || (endTime ? booking.date : undefined),
  };
}

const paths = {
  plus: "M5 12h14M12 5v14",
  upload: "M12 15V3M7 8l5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  plane: "M2 8v3l2 1-2 1v3l4-2h4l-2 7h2l5-7h5a2 2 0 1 0 0-4h-5l-5-7H8l2 7H6Z",
  calendar:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18",
  trash:
    "M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7",
  trip: "M4 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM9 7V4h6v3M7 7v13m10-13v13",
  sparkle: "M10 4Q11 13 19 14Q11 15 10 23Q9 15 1 14Q9 13 10 4ZM19 2v6m-3-3h6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "M9 6l6 6-6 6",
  external: "M6 18 18 6M7 6h11v11",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  guests:
    "M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4a3.5 3.5 0 0 1 0 7M18 15a4 4 0 0 1 4 4v2",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  moon: "M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z",
  refresh:
    "M20 10a8 8 0 0 0-14-3L3 10m0-6v6h6M4 14a8 8 0 0 0 14 3l3-3m0 6v-6h-6",
  copy: "M9 9h12v12H9ZM15 5V3H3v12h2",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function BookingAddress({ address }: { address?: string }) {
  const location = address?.trim();
  if (!location) return null;
  return (
    <a
      className="booking-address"
      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${location} in Google Maps`}
      title="Open in Google Maps"
    >
      <Icon name="pin" />
      <span>{location}</span>
      <Icon name="external" />
    </a>
  );
}
