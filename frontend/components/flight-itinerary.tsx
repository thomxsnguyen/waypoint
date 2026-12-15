import { dateLabel } from "@/lib/dates";
import type { FlightSegment } from "@/lib/types";
import { Icon } from "./booking-ui";
import styles from "./flight-itinerary.module.css";

// Keep each airport's local wall clock, even on international flights.
function airportTime(date?: string, time?: string) {
  // A browser date field may briefly contain a five-digit year while editing.
  return [date && date.length === 10 && dateLabel(date), time]
    .filter(Boolean)
    .join(" · ");
}

export function FlightSummary({
  segments,
  provider,
}: {
  segments: FlightSegment[];
  provider?: string;
}) {
  return (
    <span className={styles.summary}>
      {provider && provider !== segments[0]?.airline && (
        <span>Booked through {provider}</span>
      )}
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
          {!!leg.passengers?.length && (
            <span>Passengers · {leg.passengers.join(" · ")}</span>
          )}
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
                max={field.endsWith("date") ? "9999-12-31" : undefined}
                value={leg[field] ?? ""}
                onChange={(event) => {
                  const next = [...segments];
                  next[i] = {
                    ...leg,
                    [field]: event.target.value || undefined,
                    // A changed local time can fall on the other side of DST.
                    [field.startsWith("arrival")
                      ? "arrival_offset"
                      : "departure_offset"]: undefined,
                  };
                  onChange(next);
                }}
              />
            </label>
          ))}
          <label className={styles.passengers}>
            Passengers · one per line
            <textarea
              rows={2}
              defaultValue={leg.passengers?.join("\n")}
              onChange={(event) => {
                const names = event.target.value
                  .split("\n")
                  .map((n) => n.trim())
                  .filter(Boolean);
                const next = [...segments];
                next[i] = {
                  ...leg,
                  passengers: names.length ? names : undefined,
                };
                onChange(next);
              }}
            />
          </label>
        </div>
      ))}
    </details>
  );
}

function Airport({
  label,
  code,
  date,
  time,
}: {
  label: string;
  code: string;
  date?: string;
  time?: string;
}) {
  return (
    <div className={styles.airport}>
      <span>{label}</span>
      <b>{code}</b>
      {time && (
        <time className={styles.time} dateTime={time}>
          {time}
        </time>
      )}
      {date && <time dateTime={date}>{dateLabel(date)}</time>}
    </div>
  );
}

export function FlightItinerary({
  segments,
  title,
}: {
  segments: FlightSegment[];
  title: string;
}) {
  return (
    <div className={styles.ticket}>
      <ol aria-label="Flight itinerary">
        {segments.map((leg, i) => {
          const carrier = [
            leg.airline !== title && leg.airline,
            leg.flight_number,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={i}>
              {carrier && title !== carrier && <strong>{carrier}</strong>}
              <div className={styles.route}>
                <Airport
                  label="Departure"
                  code={leg.origin}
                  date={leg.departure_date}
                  time={leg.departure_time}
                />
                <div className={styles.path}>
                  <Icon name="plane" />
                </div>
                <Airport
                  label="Arrival"
                  code={leg.destination}
                  date={leg.arrival_date}
                  time={leg.arrival_time}
                />
              </div>
              {!!leg.passengers?.length && (
                <div className={styles.cabin}>
                  Passengers · {leg.passengers.join(" · ")}
                </div>
              )}
              {(leg.cabin || leg.seat) && (
                <div className={styles.cabin}>
                  {[leg.cabin, leg.seat && "Seat " + leg.seat]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className={styles.local}>
        <Icon name="clock" /> Local airport times
      </div>
    </div>
  );
}
