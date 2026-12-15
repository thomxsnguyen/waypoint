import Link from "next/link";
import { flightTitle } from "@/lib/flight-bookings";
import { useEffect, useState } from "react";
import { airportCodes } from "@/lib/airport-search";
import type { Activity, Organizer } from "@/lib/types";

type Booking = Organizer["reservations"][number];

function eventOnDay(
  booking: Booking,
  date: string,
): [string, string | undefined] | undefined {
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

type DayEvent = {
  booking: Booking;
  title?: string;
  label: string;
  time?: string;
  endpoint?: { airport: string; landing: boolean };
};

function firstTime(events: DayEvent[]) {
  const match = events[0]?.time?.match(
    /^(\d{1,2})(?::(\d\d))?\s*([ap]\.?m\.?)?/i,
  );
  if (!match) return 24 * 60;
  const [, hour, minute, period] = match;
  const hours = period
    ? (Number(hour) % 12) + (/^p/i.test(period) ? 12 : 0)
    : Number(hour);
  return hours * 60 + Number(minute || 0);
}

export function dayReservations(date: string, bookings: Booking[]) {
  const groups = bookings.map((booking): DayEvent[] => {
    const legs = booking.details?.segments;
    if (booking.kind === "Flight" && legs?.length) {
      const generatedName = booking.name === flightTitle(legs);
      return legs.flatMap((leg) => {
        const events: DayEvent[] = [];
        const carrier = [leg.airline, leg.flight_number]
          .filter(Boolean)
          .join(" · ");
        const title = generatedName ? carrier || "Flight" : booking.name;
        if (leg.departure_date === date)
          events.push({
            booking,
            title,
            label: "Takeoff from " + leg.origin,
            endpoint: { airport: leg.origin, landing: false },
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
            title,
            label: "In transit",
            time: leg.origin + " → " + leg.destination,
          });
        if (leg.arrival_date === date)
          events.push({
            booking,
            title,
            label: "Landing at " + leg.destination,
            endpoint: { airport: leg.destination, landing: true },
            time: leg.arrival_time,
          });
        return events;
      });
    }
    const event = eventOnDay(booking, date);
    return event ? [{ booking, label: event[0], time: event[1] }] : [];
  });
  // Sort reservations by the first local event. Preserve flight order within
  // each booking because the landing clock can precede the takeoff clock.
  return groups.sort((a, b) => firstTime(a) - firstTime(b)).flat();
}

function FlightChecks({
  activities,
  destination,
  events,
}: {
  activities: Activity[];
  destination: string;
  events: DayEvent[];
}) {
  const [airports, setAirports] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    airportCodes([destination.split(",")[0]])
      .then((codes) => {
        if (active) setAirports(codes);
      })
      .catch(() => {}); // The general warning still applies offline.
    return () => {
      active = false;
    };
  }, [destination]);

  // Only compare clocks at the trip destination. A connection or a return
  // to a different time zone cannot be ordered using these local times.
  const warnings = events.flatMap(({ endpoint, time }) => {
    if (!endpoint || !time || !airports.includes(endpoint.airport)) return [];
    const { landing, airport } = endpoint;
    const [hour, minute] = time.split(":").map(Number);
    const count = activities.filter((a) => {
      if (!a.start_time) return false;
      if (landing) return a.start_time < time;
      const [h, m] = a.start_time.split(":").map(Number);
      return h * 60 + m + a.duration_minutes > hour * 60 + minute;
    }).length;
    if (!count) return [];
    const subject = count === 1 ? "1 activity" : `${count} activities`;
    const verb = (landing ? "start" : "end") + (count === 1 ? "s" : "");
    const when = landing ? "before landing at" : "after takeoff from";
    return [`${subject} ${verb} ${when} ${airport} (${time}).`];
  });
  return (
    <small>
      {warnings.length > 0 && (
        <strong>Possible conflict. {warnings.join(" ")} </strong>
      )}
      Flight times are local to each airport. Check your plan for conflicts with
      these flights.
    </small>
  );
}

export function DayBookings({
  tripId,
  activities,
  destination,
  events,
}: {
  tripId: string;
  activities: Activity[];
  destination: string;
  events: ReturnType<typeof dayReservations>;
}) {
  if (!events.length) return null;
  return (
    <section className="day-bookings" aria-label="Day reservations">
      <h4>Your reservations</h4>
      {events.map(({ booking, title, label, time }, index) => (
        <Link
          key={(booking.id || booking.name) + "-" + index}
          href={
            booking.id
              ? `/trips/${tripId}/bookings/${booking.id}`
              : `/trips/${tripId}/organizer`
          }
        >
          <span>
            <strong>{title || booking.name}</strong>
            <small>
              {label} · {time || "Time not set"}
            </small>
          </span>
          <span aria-hidden="true">↗</span>
        </Link>
      ))}
      {events.some(({ booking }) => booking.details?.segments?.length) ? (
        <FlightChecks
          key={destination}
          activities={activities}
          destination={destination}
          events={events}
        />
      ) : (
        <small>
          Waypoint leaves 15 minutes around timed bookings when planning.
          Date-only bookings stay flexible.
        </small>
      )}
    </section>
  );
}
