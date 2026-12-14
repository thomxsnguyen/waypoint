"use client";
import Link from "next/link";
import { useState } from "react";
import { useResource } from "@/lib/api";
import { tripLength } from "@/lib/landing-plan";
import type { Trip } from "@/lib/types";
import { ErrorMessage } from "./ui";
import { DestinationPhoto } from "./destination-photo";
import styles from "./choose-trip.module.css";

const dates = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const covers = new Map([
  // Twin Lakes by Plane777, public domain. https://commons.wikimedia.org/wiki/File:Twin_Lakes_Mammoth.jpg
  ["mammoth lakes", "mammoth-lakes.jpg"],
  ["kyoto", "kyoto-800.webp"],
  ["paris", "paris.webp"],
  ["new york", "new-york.webp"],
  ["santorini", "santorini.webp"],
  ["bali", "bali.webp"],
  ["manarola", "manarola.webp"],
]);

function TripCover({ destination }: { destination: string }) {
  const cover = covers.get(destination.split(",")[0].trim().toLowerCase());
  return (
    <span
      className={styles.scene}
      style={cover ? { backgroundImage: `url(/travel/${cover})` } : undefined}
    >
      {!cover && <DestinationPhoto destination={destination} />}
    </span>
  );
}

function TripDates({ trip }: { trip: Trip }) {
  const days = tripLength(trip.start_date, trip.end_date);
  if (!(days > 0)) return null;
  return (
    <span className={styles.dates}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M7 3v4m10-4v4M3 10h18" />
      </svg>
      {dates.formatRange(new Date(trip.start_date), new Date(trip.end_date))}
      <span>
        {days} {days === 1 ? "day" : "days"}
      </span>
    </span>
  );
}

export function ChooseTrip({ saved = false }: { saved?: boolean }) {
  const [offset, setOffset] = useState(0);
  const trips = useResource<Trip[]>(`/api/v1/trips?offset=${offset}`);
  return (
    <main className={`container ${styles.page}`}>
      <Link className="back-link" href="/trips">
        ← My trips
      </Link>
      <div className={styles.intro}>
        <h1>
          {saved ? "Saved places" : "Explore"}
          <span aria-hidden="true">.</span>
        </h1>
        <p>
          {saved
            ? "Pick a trip to revisit the places you saved."
            : "Pick a trip to find things to do, places to eat, and more."}
        </p>
        <svg className={styles.route} viewBox="0 0 280 96" aria-hidden="true">
          <path
            d="M5 71C48 91 137 66 118 36S51 67 128 76Q179 84 230 30"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="5 7"
            strokeLinecap="round"
          />
          <circle cx="5" cy="71" r="4" />
          <path d="M267 4q-5-4-11 2l-10 10-25-3-5 5 22 7-10 12-10-1-3 3 11 5 5 11 3-3-1-10 12-10 7 22 5-5-3-25 10-10q6-6 3-10" />
        </svg>
      </div>
      <ErrorMessage message={trips.error} retry={trips.reload} />
      {trips.loading && <p role="status">Loading trips…</p>}
      <div className={styles.grid}>
        {trips.data?.map((trip) => (
          <Link
            className={styles.card}
            key={trip.id}
            href={`/trips/${trip.id}/itinerary?places=${saved ? "saved" : "search"}#discover`}
          >
            <TripCover destination={trip.destination} />
            <span className={styles.details}>
              <span className={styles.location}>
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0Z" />
                  <circle cx="12" cy="10" r="2.7" />
                </svg>
                {trip.destination}
              </span>
              <strong>{trip.name}</strong>
              <TripDates trip={trip} />
              <span className={styles.action}>
                {saved ? "View saved places" : "Explore places"}
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M4 12h16m-7-7 7 7-7 7" />
                </svg>
              </span>
            </span>
          </Link>
        ))}
      </div>
      {trips.data?.length === 0 &&
        (offset === 0 ? (
          <Link className="button" href="/plan">
            Start planning
          </Link>
        ) : (
          <p>No more trips.</p>
        ))}
      <div className="actions">
        {offset > 0 && (
          <button onClick={() => setOffset(offset - 50)}>Previous</button>
        )}
        {trips.data?.length === 50 && (
          <button onClick={() => setOffset(offset + 50)}>Next</button>
        )}
      </div>
    </main>
  );
}
