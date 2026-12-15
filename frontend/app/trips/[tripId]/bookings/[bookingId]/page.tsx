"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import Script from "next/script";
import { authorize, clientId, discover, sameBooking } from "@/lib/gmail";
import { manageFlight, mergeFlight } from "@/lib/flight-bookings";
import { officialBooking } from "@/lib/booking-details";
import { useAPI, json, useResource } from "@/lib/api";
import { dateLabel, tripTimeZoneLabel } from "@/lib/dates";
import type { Organizer } from "@/lib/types";
import { FlightItinerary } from "@/components/flight-itinerary";
import { BookingLogo, GmailLogo } from "@/components/booking-logos";
import { BookingAddress, Icon, bookingSchedule } from "@/components/booking-ui";
import styles from "./booking.module.css";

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
  const segments =
    booking?.kind === "Flight" ? booking.details?.segments : undefined;
  const flightSearch = segments?.length
    ? `${segments[0].origin} ${segments[0].destination}`
    : "";
  const api = useAPI();
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const refreshScan = useRef<AbortController | null>(null);
  useEffect(() => () => refreshScan.current?.abort(), [bookingId]);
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
    const controller = new AbortController();
    refreshScan.current = controller;
    setWorking(true);
    setNotice("");
    try {
      const grant = await authorize();
      const keyword =
        booking.reference ||
        flightSearch ||
        booking.name
          .replace(/^reservation for /i, "")
          .split(",")[0]
          .slice(0, 65);
      const matches = [];
      for await (const { candidates } of discover(
        grant.access_token,
        controller.signal,
        { keyword, staysOnly: false, saved: [] },
      )) {
        matches.push(...candidates.filter((r) => sameBooking(booking, r)));
      }
      if (controller.signal.aborted) return;
      if (!matches.length) {
        setNotice(
          "No matching confirmation found. Try opening the original email in Gmail.",
        );
        return;
      }
      if (
        booking.reference &&
        matches.some(
          (m) =>
            m.change &&
            m.reference &&
            m.reference.toUpperCase() === booking.reference.toUpperCase(),
        )
      ) {
        setNotice(
          "A change notice matches this booking. Review it in Import from Gmail before updating your plans.",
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
      let updated = { ...booking };
      for (const match of matches) {
        if (
          updated.reference &&
          match.reference &&
          updated.reference.toUpperCase() !== match.reference.toUpperCase()
        )
          continue;
        if (
          updated.kind === "Flight" &&
          match.kind === "Flight" &&
          match.details?.segments?.length
        ) {
          // Keep reviewed values. Fill missing fields from newer messages first.
          updated = mergeFlight(updated, match);
          continue;
        }
        if (
          !updated.date ||
          (updated.inferred && match.date && !match.inferred)
        ) {
          updated.date = match.date || updated.date;
          if (match.date) updated.inferred = match.inferred;
        }
        if (
          match.originalSubject === updated.name &&
          match.source_hash === booking.source_hash
        ) {
          updated.name = match.name;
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
  const schedule = booking && bookingSchedule(booking);
  const details = booking?.details;
  const airline = segments && manageFlight(segments);
  const official = officialBooking(details?.url);
  const gmail =
    booking?.source_hash &&
    !booking.source &&
    "https://mail.google.com/mail/u/0/#search/" +
      encodeURIComponent(
        booking.reference ||
          flightSearch ||
          '"' + booking.name.replaceAll('"', "") + '"',
      );
  const stay = schedule?.stay;
  const provider =
    airline ||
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
      {booking && schedule && (
        <article className={styles.card}>
          <div className={styles.source}>
            <strong>
              <BookingLogo booking={booking} />
              {details?.provider || booking.kind}
            </strong>
            <span>{trip.name}</span>
          </div>
          {booking.status === "cancelled" && <strong>Cancelled</strong>}
          {booking.source && (
            <small>
              {booking.source === "file"
                ? "Imported from a file"
                : "Pasted confirmation"}
            </small>
          )}
          <h2>{stay ? schedule.dates.title : booking.name}</h2>
          <BookingAddress address={details?.address} />
          {segments?.length ? (
            <FlightItinerary segments={segments} title={booking.name} />
          ) : (
            <div className={styles.schedule}>
              <dl className={styles.dates}>
                <BookingDate
                  label={
                    schedule.startLabel === "Date"
                      ? "Booking date"
                      : `${schedule.startLabel} date`
                  }
                  date={booking.date}
                  fallback={schedule.dates.startLabel}
                  time={schedule.startTime}
                  inferred={booking.inferred}
                />
                {(stay || schedule.endDate) && (
                  <BookingDate
                    label={`${schedule.endLabel} date`}
                    date={schedule.endDate}
                    fallback={schedule.dates.endLabel}
                    time={schedule.endTime}
                  />
                )}
              </dl>
              <div className={styles.facts}>
                {stay && schedule.dates.nights && schedule.dates.nights > 0 ? (
                  <span>
                    <Icon name="moon" />
                    {schedule.dates.nights}{" "}
                    {schedule.dates.nights === 1 ? "night" : "nights"}
                  </span>
                ) : null}
                {!!details?.passengers?.length && (
                  <span>
                    <Icon name="guests" />
                    Passengers · {details.passengers.join(" · ")}
                  </span>
                )}
                {details?.guests && (
                  <span>
                    <Icon name="guests" />
                    {details.guests}{" "}
                    {details.guests === "1" ? "guest" : "guests"}
                  </span>
                )}
                <span title="Trip time zone">
                  <Icon name="clock" />
                  {zone}
                </span>
              </div>
            </div>
          )}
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
                {airline
                  ? "Manage flight"
                  : official
                    ? "Open reservation"
                    : "Open Airbnb Trips"}{" "}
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
