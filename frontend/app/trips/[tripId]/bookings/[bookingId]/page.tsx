"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import Script from "next/script";
import { authorize, clientId, discover, sameBooking } from "@/lib/gmail";
import { officialBooking, stayDates } from "@/lib/booking-details";
import { useAPI, json, useResource } from "@/lib/api";
import { dateLabel, tripTimeZoneLabel } from "@/lib/dates";
import type { Organizer } from "@/lib/types";
import { AirbnbLogo, GmailLogo } from "@/components/booking-logos";
import styles from "./booking.module.css";

const paths = {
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

function Icon({ name }: { name: keyof typeof paths }) {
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

function BookingDate({
  label,
  date,
  fallback,
  time,
  inferred,
}: {
  label: string;
  date?: string;
  fallback?: string;
  time?: string;
  inferred?: boolean;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {date ? (
          <time dateTime={date}>
            <span className={styles.weekday}>
              {dateLabel(date, { weekday: "short" })},{" "}
            </span>
            {dateLabel(date)}
          </time>
        ) : (
          fallback || "Date pending"
        )}
        {time && <span>{time}</span>}
        {inferred && <small>Estimated year</small>}
      </dd>
    </div>
  );
}

function Reference({ value }: { value: string }) {
  const [status, setStatus] = useState("");
  return (
    <>
      <span>{value}</span>
      <button
        className={styles.copy}
        aria-label="Copy code"
        title="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
          } catch {
            setStatus("Select the code to copy it manually.");
          }
        }}
      >
        <Icon name="copy" />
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
  useEffect(() => {
    if (
      notice !== "Booking refreshed from Gmail." &&
      notice !== "No additional details found."
    )
      return;
    const timeout = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timeout);
  }, [notice]);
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
  const stay = booking?.kind === "Airbnb" || booking?.kind === "Hotel";
  const provider =
    official ||
    (booking?.kind === "Airbnb" ? "https://www.airbnb.com/trips" : undefined);
  const zone = tripTimeZoneLabel(trip.timezone, trip.start_date);
  return (
    <section className={styles.detail}>
      <Link className={styles.back} href={base + "#bookings"}>
        <Icon name="back" /> Your bookings
      </Link>
      {loading && <p role="status">Loading booking…</p>}
      <ErrorMessage message={error} retry={reload} />
      {data && !booking && (
        <p role="status">This booking is no longer available.</p>
      )}
      {booking && dates && (
        <article className={styles.card}>
          <div className={styles.source}>
            <strong>
              {booking.kind === "Airbnb" && <AirbnbLogo />}
              {booking.kind}
            </strong>
            <span>{trip.name}</span>
          </div>
          <h2>{stay ? dates.title : booking.name}</h2>
          {details?.address?.trim() && (
            <a
              className={styles.address}
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(details.address.trim())}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${details.address} in Google Maps`}
              title="Open in Google Maps"
            >
              <Icon name="pin" />
              <span>{details.address}</span>
              <Icon name="external" />
            </a>
          )}
          <div className={styles.schedule}>
            <dl className={styles.dates}>
              <BookingDate
                label={stay ? "Check-in date" : "Booking date"}
                date={booking.date}
                fallback={dates.startLabel}
                time={details?.arrival_time}
                inferred={booking.inferred}
              />
              {stay && (
                <BookingDate
                  label="Check-out date"
                  date={dates.end}
                  fallback={dates.endLabel}
                  time={details?.departure_time}
                />
              )}
            </dl>
            <div className={styles.facts}>
              {stay && dates.nights && dates.nights > 0 ? (
                <span>
                  <Icon name="moon" />
                  {dates.nights} {dates.nights === 1 ? "night" : "nights"}
                </span>
              ) : null}
              {details?.guests && (
                <span>
                  <Icon name="guests" />
                  {details.guests} {details.guests === "1" ? "guest" : "guests"}
                </span>
              )}
              <span title="Trip time zone">
                <Icon name="clock" />
                {zone}
              </span>
            </div>
          </div>
          {(booking.reference || details?.total) && (
            <dl className={styles.extras}>
              {booking.reference && (
                <div>
                  <dt>Confirmation code</dt>
                  <dd>
                    <Reference key={booking.id} value={booking.reference} />
                  </dd>
                </div>
              )}
              {details?.total && (
                <div>
                  <dt>Booking total</dt>
                  <dd>{details.total}</dd>
                </div>
              )}
            </dl>
          )}
          <div className={styles.actions}>
            {provider && (
              <a
                className={styles.primary}
                href={provider}
                target="_blank"
                rel="noreferrer"
              >
                {official ? "Open reservation" : "Open Airbnb Trips"}{" "}
                <Icon name="external" />
              </a>
            )}
            {gmail && (
              <div className={styles.mail}>
                <a href={gmail} target="_blank" rel="noreferrer">
                  <GmailLogo />
                  Find in Gmail
                  <Icon name="external" />
                </a>
                {clientId && (
                  <>
                    <Script
                      src="https://accounts.google.com/gsi/client"
                      onReady={() => setReady(true)}
                      onError={() =>
                        setNotice("Google sign-in could not load.")
                      }
                    />
                    <button
                      className={styles.refresh}
                      disabled={!ready || working}
                      onClick={refresh}
                      title="Refresh from Gmail"
                      aria-label="Refresh from Gmail"
                      aria-busy={working}
                    >
                      <Icon name="refresh" />
                    </button>
                  </>
                )}
              </div>
            )}
            <Link className={styles.manage} href={base + "/organizer"}>
              Manage reservations
              <Icon name="next" />
            </Link>
          </div>
          <div className={styles.notice} role="status">
            {working ? "Checking Gmail…" : notice}
          </div>
        </article>
      )}
    </section>
  );
}
