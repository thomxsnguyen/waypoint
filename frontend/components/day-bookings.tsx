import Link from "next/link";
import { flightTitle } from "@/lib/flight-bookings";
import { useResource } from "@/lib/api";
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
};

function eventTime(event?: DayEvent) {
  const match = event?.time?.match(/^(\d{1,2})(?::(\d\d))?\s*([ap]\.?m\.?)?/i);
  if (!match) return 24 * 60;
  const [, hour, minute, period] = match;
  const hours = period
    ? (Number(hour) % 12) + (/^p/i.test(period) ? 12 : 0)
    : Number(hour);
  return hours * 60 + Number(minute || 0);
}

export function dayReservations(date: string, bookings: Booking[]) {
  const groups = bookings.map((booking): DayEvent[] => {
    if (booking.status === "cancelled") return [];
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
  return groups.sort((a, b) => eventTime(a[0]) - eventTime(b[0])).flat();
}

type Window = [number, number];
type Schedule = {
  busy: Window[];
  flights: Window[];
  incomplete: boolean;
  check_in_minutes: number;
  transfer_minutes: number;
};

function minutes(clock: string) {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
}
function clock(t: number) {
  return [Math.floor(t / 60), t % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function overlaps(ranges: Window[], start: number, duration: number) {
  return ranges.some(([a, b]) => start < b && a < start + duration);
}

// Offer each displaced stop a distinct opening. The original itinerary stays
// intact until a traveler reviews and saves an individual edit.
function suggestions(
  schedule: Schedule,
  activities: Activity[],
  previous: Activity[],
) {
  const occupied = [...schedule.busy];
  const conflicts: Activity[] = [];
  function reserve(start: number, duration: number) {
    occupied.push([start - 15, start + duration + 15]);
  }
  for (const a of previous) {
    if (a.start_time) reserve(minutes(a.start_time) - 1440, a.duration_minutes);
  }
  for (const a of activities) {
    if (!a.start_time) continue;
    const start = minutes(a.start_time);
    reserve(start, a.duration_minutes);
    if (overlaps(schedule.flights, start, a.duration_minutes))
      conflicts.push(a);
  }
  return conflicts.map((activity) => {
    const length = activity.duration_minutes;
    let best: number | undefined;
    const original = minutes(activity.start_time!);
    for (let start = 8 * 60; start + length <= 21 * 60; start += 15) {
      if (overlaps(occupied, start, length)) continue;
      if (
        best === undefined ||
        Math.abs(start - original) < Math.abs(best - original)
      )
        best = start;
    }
    if (best !== undefined) reserve(best, length);
    return { activity, time: best === undefined ? undefined : clock(best) };
  });
}

export function DayBookings({
  tripId,
  dayId,
  organizer,
  activities,
  previous,
  events,
  titleFor,
  review,
}: {
  tripId: string;
  dayId: string;
  organizer: Organizer | null;
  activities: Activity[];
  previous: Activity[];
  events: DayEvent[];
  titleFor: (activity: Activity) => string;
  review: (activity: Activity, start?: string) => void;
}) {
  const hasFlights = organizer?.reservations.some(
    (r) => r.kind === "Flight" && r.status !== "cancelled",
  );
  const {
    data: schedule,
    error,
    reload,
  } = useResource<Schedule>(
    hasFlights ? "/api/v1/days/" + dayId + "/reservation-schedule" : null,
    String(organizer?.revision),
  );
  const flightDay = events.some(({ booking }) => booking.kind === "Flight");
  if (!events.length && !schedule?.flights.length && !error) return null;
  const changes =
    schedule && !error ? suggestions(schedule, activities, previous) : [];
  const stays = events.filter(
    (event) =>
      (event.label === "Check-in" || event.label === "Check-out") &&
      schedule &&
      !error &&
      overlaps(schedule.flights, eventTime(event), 1),
  );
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
      {error ? (
        <small>
          Flight checks unavailable.{" "}
          <button className="small outline" onClick={reload}>
            Try again
          </button>
        </small>
      ) : flightDay || schedule?.flights.length ? (
        <small>
          {events.some(({ booking }) => booking.details?.segments?.length) &&
            "Flight times are local to each airport. "}
          {schedule && (
            <>
              {schedule.flights.length > 0 && (
                <strong>
                  Travel in trip time ·{" "}
                  {schedule.flights
                    .map(([start, end]) => clock(start) + "–" + clock(end))
                    .join(", ")}
                  .{" "}
                </strong>
              )}
              Allow {schedule.check_in_minutes} min for check-in and{" "}
              {schedule.transfer_minutes} min each way for airport transfers.
              {schedule.incomplete &&
                " Some flight times couldn’t be verified. Check the original booking."}
            </>
          )}
        </small>
      ) : (
        <small>
          Waypoint leaves 15 minutes around timed bookings when planning.
          Date-only bookings stay flexible.
        </small>
      )}
      {stays.map(({ booking, label }, i) => (
        <small key={(booking.id || booking.name) + label + i}>
          <strong>
            {label} at {booking.name} overlaps travel.
          </strong>{" "}
          {label === "Check-in"
            ? "Confirm a later arrival with the property."
            : "Arrange early checkout with the property."}
        </small>
      ))}
      {changes.length > 0 && (
        <div className="flight-adjustments" role="status">
          <strong>Flight conflict</strong>
          {changes.map(({ activity, time }) => (
            <div key={activity.id}>
              <span>
                {titleFor(activity)} at {activity.start_time} overlaps travel.{" "}
                {time ? "" : "Try another day."}
              </span>
              <button
                className="small outline"
                onClick={() => review(activity, time)}
              >
                {time ? "Review " + time : "Edit activity"}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
