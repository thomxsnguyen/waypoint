"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import Script from "next/script";
import { authorize, clientId, discover, sameBooking } from "@/lib/gmail";
import { officialBooking, stayDates } from "@/lib/booking-details";
import { useAPI, json, useResource } from "@/lib/api";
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
  const api = useAPI();
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  async function refresh() {
    if (!booking || !data || working) return;
    setWorking(true);
    setNotice("");
    try {
      const grant = await authorize();
      const keyword =
        booking.reference ||
        booking.name
          .replace(/^reservation for /i, "")
          .split(",")[0]
          .slice(0, 65);
      const result = await discover(
        grant.access_token,
        new AbortController().signal,
        { keyword, staysOnly: false },
      );
      const matches = result.candidates.filter((r) => sameBooking(booking, r));
      if (!matches.length) {
        setNotice(
          "No matching confirmation found. Try opening the original email in Gmail.",
        );
        return;
      }
      const references = new Set(
        matches.map((m) => m.reference.toUpperCase()).filter(Boolean),
      );
      if (references.size > 1) {
        setNotice(
          "Several reservations match. Check the original confirmation in Gmail.",
        );
        return;
      }
      const updated = { ...booking };
      for (const match of matches) {
        if (
          updated.reference &&
          match.reference &&
          updated.reference !== match.reference
        )
          continue;
        if (
          !updated.date ||
          (updated.inferred && match.date && !match.inferred)
        ) {
          updated.date = match.date || updated.date;
          if (match.date) updated.inferred = match.inferred;
        }
        updated.reference ||= match.reference;
        if (match.details && Object.keys(match.details).length) {
          updated.details = { ...match.details, ...updated.details };
        }
      }
      if (JSON.stringify(updated) === JSON.stringify(booking)) {
        setNotice("No additional details found.");
        return;
      }
      await api(
        `/api/v1${base}/organizer`,
        json("PUT", {
          ...data,
          reservations: data.reservations.map((r) =>
            r.id === booking.id ? updated : r,
          ),
        }),
      );
      reload();
      setNotice("Booking refreshed from Gmail.");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  const dates = booking && stayDates(booking);
  const details = booking?.details;
  const official = officialBooking(details?.url);
  const gmail =
    booking?.source_hash &&
    "https://mail.google.com/mail/u/0/#search/" +
      encodeURIComponent(
        booking.reference ||
          'subject:"' + booking.name.replaceAll('"', "") + '"',
      );
  const format = (date: string) =>
    dateLabel(date, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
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
                  <time dateTime={booking.date}>{format(booking.date)}</time>
                ) : (
                  dates?.startLabel || "Not in confirmation"
                )}
                {details?.arrival_time && " · " + details.arrival_time}
                {booking.inferred && <small>Estimated year</small>}
              </dd>
            </div>
            {stay && (
              <div>
                <dt>Check-out date</dt>
                <dd>
                  {dates?.end ? (
                    <time dateTime={dates.end}>{format(dates.end)}</time>
                  ) : (
                    dates?.endLabel || "Not in confirmation"
                  )}
                  {details?.departure_time && " · " + details.departure_time}
                  {dates?.nights && dates.nights > 0 ? (
                    <small>
                      {dates.nights} {dates.nights === 1 ? "night" : "nights"}
                    </small>
                  ) : null}
                </dd>
              </div>
            )}
            {details?.address && (
              <div>
                <dt>Property address</dt>
                <dd>{details.address}</dd>
              </div>
            )}
            {details?.guests && (
              <div>
                <dt>Guests</dt>
                <dd>{details.guests}</dd>
              </div>
            )}
            {details?.total && (
              <div>
                <dt>Booking total</dt>
                <dd>{details.total}</dd>
              </div>
            )}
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
          <div className="booking-actions">
            {official ? (
              <a
                className="button"
                href={official}
                target="_blank"
                rel="noreferrer"
              >
                Open reservation ↗
              </a>
            ) : (
              booking.kind === "Airbnb" && (
                <a
                  className="button"
                  href="https://www.airbnb.com/trips"
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Airbnb Trips ↗
                </a>
              )
            )}
            {gmail && (
              <a href={gmail} target="_blank" rel="noreferrer">
                Find original in Gmail ↗
              </a>
            )}
            {gmail && clientId && (
              <>
                <Script
                  src="https://accounts.google.com/gsi/client"
                  onReady={() => setReady(true)}
                  onError={() => setNotice("Google sign-in could not load.")}
                />
                <button
                  className="secondary small"
                  disabled={!ready || working}
                  onClick={refresh}
                >
                  {working ? "Checking Gmail…" : "Refresh from Gmail"}
                </button>
              </>
            )}
            <Link href={base + "/organizer"}>Manage reservations →</Link>
            {notice && <p role="status">{notice}</p>}
          </div>
        </article>
      )}
    </section>
  );
}
