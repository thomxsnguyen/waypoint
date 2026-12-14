import { tripTimeZoneLabel } from "@/lib/dates";
import type { Organizer, Trip } from "@/lib/types";
import styles from "./booking-times.module.css";

type Details = NonNullable<Organizer["reservations"][number]["details"]>;
type TimeField = "departure_time" | "arrival_time" | "checkout";

export function timingError(kind: string, date: string, details: Details = {}) {
  const flight = kind === "Flight";
  const stay = kind === "Hotel" || kind === "Airbnb";
  const start = flight ? details.departure_time : details.arrival_time;
  const end = flight ? details.arrival_time : details.departure_time;
  const endDate = details.checkout;
  if ((start || end || endDate) && !date)
    return "Enter the booking date for these times.";
  if (stay && ((endDate && endDate <= date) || (end && !endDate)))
    return "Choose a check-out date after check-in.";
  if (flight && endDate && endDate < date)
    return "Choose an arrival date on or after departure.";
  if (!stay && !flight && end && !start)
    return "Enter a start time for this reservation.";
  if (start && end && (!endDate || endDate === date) && end <= start)
    return flight
      ? "Choose a later arrival time or the arrival date for an overnight flight."
      : "Choose an end time after the start time.";
}

export function BookingTimes({
  trip,
  kind,
  details,
  onChange,
}: {
  trip: Trip;
  kind: string;
  details?: Details;
  onChange?: (details: Details) => void;
}) {
  const flight = kind === "Flight";
  const stay = kind === "Hotel" || kind === "Airbnb";
  function field(label: string, key: TimeField) {
    return (
      <label>
        {label}{" "}
        <span className="optional" aria-hidden="true">
          (optional)
        </span>
        <input
          aria-label={label}
          type={key === "checkout" ? "date" : "time"}
          name={key}
          defaultValue={onChange ? undefined : details?.[key]}
          value={onChange ? (details?.[key] ?? "") : undefined}
          onChange={(e) =>
            onChange?.({ ...details, [key]: e.target.value || undefined })
          }
        />
      </label>
    );
  }
  return (
    <details className={styles.timing}>
      <summary>
        {stay
          ? "Check-in and check-out"
          : flight
            ? "Departure and arrival"
            : "Start and end times"}
      </summary>
      <p>
        {flight && "Use your departure date above. "}
        {stay && "Use your check-in date above. "}
        Enter times in {tripTimeZoneLabel(trip.timezone, trip.start_date)}.
      </p>
      <div className={styles.timeFields}>
        {field(
          stay ? "Check-in time" : flight ? "Departure time" : "Start time",
          flight ? "departure_time" : "arrival_time",
        )}
        {(stay || flight) &&
          field(stay ? "Check-out date" : "Arrival date", "checkout")}
        {field(
          stay ? "Check-out time" : flight ? "Arrival time" : "End time",
          flight ? "arrival_time" : "departure_time",
        )}
      </div>
    </details>
  );
}
