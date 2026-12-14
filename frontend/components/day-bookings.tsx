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
    if (booking.kind === "Flight" && booking.details?.segments?.length) {
      return booking.details.segments.flatMap((leg) => {
        const events = [];
        if (leg.departure_date === date)
          events.push({
            booking,
            label: "Takeoff from " + leg.origin,
            time: leg.departure_time,
          });
        // A date-line crossing can skip a calendar date. Show the route,
        // not an assumed full-day duration or the gap between connections.
        if (
          leg.departure_date &&
          leg.arrival_date &&
          leg.departure_date < date &&
          date < leg.arrival_date
        )
          events.push({
            booking,
            label: "In transit",
            time: leg.origin + " → " + leg.destination,
          });
        if (leg.arrival_date === date)
          events.push({
            booking,
            label: "Landing at " + leg.destination,
            time: leg.arrival_time,
          });
        return events;
      });
    }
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
      {events.map(({ booking, label, time }, index) => (
        <Link
          key={(booking.id || booking.name) + "-" + index}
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
        {events.some(({ booking }) => booking.details?.segments?.length)
          ? "Flight times are local to each airport. Check your plan for conflicts with these flights."
          : "Waypoint leaves 15 minutes around timed bookings when planning. Date-only bookings stay flexible."}
      </small>
    </section>
  );
}
