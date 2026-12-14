import { dateLabel } from "@/lib/dates";
import type { FlightSegment } from "@/lib/types";
import styles from "./flight-itinerary.module.css";

// Keep each airport's local wall clock, even on international flights.
function airportTime(date?: string, time?: string) {
  return [date && dateLabel(date), time].filter(Boolean).join(" · ");
}

export function FlightSummary({ segments }: { segments: FlightSegment[] }) {
  return (
    <span className={styles.summary}>
      {segments.map((leg, i) => (
        <span className={styles.leg} key={i}>
          <span>
            <b>{leg.origin}</b>{" "}
            {airportTime(leg.departure_date, leg.departure_time)}
          </span>
          <span>
            → <b>{leg.destination}</b>{" "}
            {airportTime(leg.arrival_date, leg.arrival_time)}
          </span>
          {segments.length > 1 && leg.flight_number}
        </span>
      ))}
      {segments.some((leg) => leg.departure_time || leg.arrival_time) && (
        <span className={styles.note}>Local airport times</span>
      )}
    </span>
  );
}

const timingFields = [
  ["departure_date", "Departure date"],
  ["departure_time", "Departure time"],
  ["arrival_date", "Arrival date"],
  ["arrival_time", "Arrival time"],
] as const;

export function FlightTimes({
  segments,
  onChange,
}: {
  segments: FlightSegment[];
  onChange: (legs: FlightSegment[]) => void;
}) {
  return (
    <details className={styles.edit}>
      <summary>Departure and arrival</summary>
      <p>
        Use the local date and time at each airport. All fields are optional.
      </p>
      {segments.map((leg, i) => (
        <div className={styles.fields} key={i}>
          <b>
            {leg.origin} → {leg.destination}
          </b>
          {timingFields.map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                type={field.endsWith("date") ? "date" : "time"}
                value={leg[field] ?? ""}
                onChange={(event) => {
                  const next = [...segments];
                  next[i] = {
                    ...leg,
                    [field]: event.target.value || undefined,
                  };
                  onChange(next);
                }}
              />
            </label>
          ))}
        </div>
      ))}
    </details>
  );
}
