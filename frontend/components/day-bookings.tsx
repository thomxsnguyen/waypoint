import Link from "next/link";
import type { Organizer } from "@/lib/types";

type Booking = Organizer["reservations"][number];

function eventOnDay(booking: Booking, date: string) {
  const { kind, details } = booking;
  const starts = booking.date === date;
  const ends = details?.checkout === date;
  if (
    kind === "Flight" &&
    booking.date &&
    booking.date < date &&
    details?.checkout &&
    date < details.checkout
  )
    return [
      "In transit",
      details.departure_time && details.arrival_time ? "All day" : undefined,
    ];
  if (!starts && !ends) return;
  const arrival = details?.arrival_time;
  const departure = details?.departure_time;
  if (kind === "Hotel" || kind === "Airbnb") {
    return [starts ? "Check-in" : "Check-out", starts ? arrival : departure];
  }
  if (kind === "Flight") {
    if (!starts) return ["Landing", arrival];
    if (details?.checkout && !ends) return ["Takeoff", departure];
    if (!departure && arrival) return ["Landing", arrival];
    if (departure && !arrival) return ["Takeoff", departure];
    return [kind, [departure, arrival].filter(Boolean).join(" – ")];
  }
  return [kind, [arrival, departure].filter(Boolean).join(" – ")];
}

export function dayReservations(date: string, bookings: Booking[]) {
  return bookings.flatMap((booking) => {
    const event = eventOnDay(booking, date);
    return event ? [{ booking, label: event[0], time: event[1] }] : [];
  });
}

export function DayBookings({
  tripId,
  events,
}: {
  tripId: string;
  events: ReturnType<typeof dayReservations>;
}) {
  if (!events.length) return null;
  return (
    <section className="day-bookings" aria-label="Day reservations">
      <h4>Your reservations</h4>
      {events.map(({ booking, label, time }) => (
        <Link
          key={booking.id || booking.name}
          href={
            booking.id
              ? `/trips/${tripId}/bookings/${booking.id}`
              : `/trips/${tripId}/organizer`
          }
        >
          <span>
            <strong>{booking.name}</strong>
            <small>
              {label} · {time || "Time not set"}
            </small>
          </span>
          <span aria-hidden="true">↗</span>
        </Link>
      ))}
      <small>
        Waypoint leaves 15 minutes around timed bookings when planning.
        Date-only bookings stay flexible.
      </small>
    </section>
  );
}
