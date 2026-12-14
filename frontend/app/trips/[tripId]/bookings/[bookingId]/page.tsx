"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import { useResource } from "@/lib/api";
import { dateLabel, tripTimeZoneLabel } from "@/lib/dates";
import type { Organizer } from "@/lib/types";

function Reference({ value }: { value: string }) {
  const [status, setStatus] = useState("");
  return (
    <>
      <span>{value}</span>
      <button
        className="secondary small"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
          } catch {
            setStatus("Select the code to copy it manually.");
          }
        }}
      >
        Copy code
      </button>
      <small role="status">{status}</small>
    </>
  );
}

export default function BookingDetails() {
  const { trip } = useTrip();
  const { bookingId } = useParams<{ bookingId: string }>();
  const base = `/trips/${trip.id}`;
  const { data, loading, error, reload } = useResource<Organizer>(
    `/api/v1${base}/organizer`,
  );
  const booking = data?.reservations.find((r) => r.id === bookingId);
  const stay = booking?.kind === "Airbnb" || booking?.kind === "Hotel";
  return (
    <section className="booking-detail">
      <Link className="back-link" href={base + "#bookings"}>
        ← Your bookings
      </Link>
      {loading && <p role="status">Loading booking…</p>}
      <ErrorMessage message={error} retry={reload} />
      {data && !booking && (
        <p role="status">This booking is no longer available.</p>
      )}
      {booking && (
        <article className="panel">
          <div className="booking-banner">
            <p className="eyebrow">
              {booking.kind} ·{" "}
              {booking.source_hash ? "Imported from Gmail" : "Reservation"}
            </p>
            <h2>{booking.name}</h2>
          </div>
          <dl>
            <div>
              <dt>{stay ? "Check-in date" : "Booking date"}</dt>
              <dd>
                {booking.date ? (
                  <time dateTime={booking.date}>
                    {dateLabel(booking.date, {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                    {booking.inferred && " (estimated year)"}
                  </time>
                ) : (
                  "Date unavailable"
                )}
              </dd>
            </div>
            <div>
              <dt>Confirmation reference</dt>
              <dd>
                {booking.reference ? (
                  <Reference key={booking.id} value={booking.reference} />
                ) : (
                  "No reference saved"
                )}
              </dd>
            </div>
            <div>
              <dt>Saved to</dt>
              <dd>{trip.name}</dd>
            </div>
            <div>
              <dt>Trip time zone</dt>
              <dd>{tripTimeZoneLabel(trip.timezone, trip.start_date)}</dd>
            </div>
          </dl>
          <Link href={base + "/organizer"}>Manage reservations →</Link>
        </article>
      )}
    </section>
  );
}
