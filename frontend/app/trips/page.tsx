"use client";
import { DestinationPhoto } from "@/components/destination-photo";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useResource } from "@/lib/api";
import { tripLength } from "@/lib/landing-plan";
import { dateLabel, tripStatus } from "@/lib/dates";
import type { Trip } from "@/lib/types";
import { ErrorMessage } from "@/components/ui";
import { AssistantEntry } from "@/components/assistant-entry";
export default function Trips() {
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All trips");
  useEffect(() => {
    const term = query.trim();
    if (term === search) return;
    const timer = setTimeout(() => {
      setSearch(term);
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, search]);
  const params = new URLSearchParams({ offset: String(offset) });
  if (search) params.set("q", search);
  if (status !== "All trips") params.set("status", status);
  const { data, error, loading, reload } = useResource<
    (Trip & { planned_days?: number })[]
  >(`/api/v1/trips?${params}`);
  const visible = data || [];
  return (
    <main className="container">
      <div className="page-heading">
        <div>
          <p className="eyebrow">A world of possibilities</p>
          <h1>My trips</h1>
          <p className="muted">From the first idea to your last day away.</p>
        </div>
        <Link className="button" href="/plan">
          ＋ New trip
        </Link>
      </div>
      <div className="trip-tools" role="search">
        <label>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10.5" cy="10.5" r="7" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            type="search"
            aria-label="Find a trip"
            maxLength={200}
            placeholder="Search by trip or destination"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4m10-4v4M3 11h18" />
          </svg>
          <select
            aria-label="Travel dates"
            value={status}
            onChange={(e) => {
              setOffset(0);
              setStatus(e.target.value);
            }}
          >
            {["All trips", "Draft", "Upcoming", "In progress", "Past"].map(
              (item) => (
                <option key={item}>{item}</option>
              ),
            )}
          </select>
        </label>
      </div>
      <ErrorMessage message={error} retry={reload} />
      {loading ? (
        <p role="status">Loading your trips…</p>
      ) : data?.length === 0 &&
        !search &&
        status === "All trips" &&
        offset === 0 ? (
        <section className="empty panel">
          <span className="empty-icon" aria-hidden="true">
            ↗
          </span>
          <h2>Where will you go next?</h2>
          <p>Create a trip, collect your favorite places, and make a plan.</p>
          <Link className="button" href="/plan">
            Plan your first trip
          </Link>
        </section>
      ) : (
        <>
          {!error && !visible.length && (
            <p role="status">
              No matching trips. Try another destination or adjust your filter.
            </p>
          )}
          <div className="trip-grid">
            {visible.map((trip, i) => (
              <Link
                key={trip.id}
                href={`/trips/${trip.id}`}
                className="trip-card"
              >
                <div className={`trip-art art-${i % 3}`} aria-hidden="true">
                  <div className="sun" />
                  <div className="terrain terrain-back" />
                  <div className="terrain" />
                  <DestinationPhoto
                    key={trip.destination}
                    destination={trip.destination}
                  />
                </div>
                <div className="trip-card-body">
                  <div className="row">
                    <span className="eyebrow">{trip.destination}</span>
                    <span className="badge">
                      {tripStatus(
                        trip.start_date,
                        trip.end_date,
                        trip.timezone,
                      )}
                    </span>
                  </div>
                  <h2>{trip.name}</h2>
                  {trip.shared && (
                    <span className="badge">
                      {trip.role === "owner"
                        ? "Shared by you"
                        : trip.role === "editor"
                          ? "Shared with you · Editor"
                          : "Shared with you · Viewer"}
                    </span>
                  )}
                  <p className="muted">
                    {dateLabel(trip.start_date)} – {dateLabel(trip.end_date)} ·{" "}
                    {tripLength(trip.start_date, trip.end_date)} days
                  </p>
                  {trip.planned_days !== undefined && (
                    <p>
                      {trip.planned_days
                        ? `${trip.planned_days} of ${tripLength(trip.start_date, trip.end_date)} days planned`
                        : "Draft · No activities yet"}
                    </p>
                  )}
                  <span className="text-link">
                    Open trip <span aria-hidden="true">↗</span>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
      {(offset > 0 || data?.length === 50) && (
        <div className="actions">
          <button
            className="secondary"
            disabled={offset === 0}
            onClick={() => setOffset((n) => Math.max(0, n - 50))}
          >
            Previous
          </button>
          <button
            className="secondary"
            disabled={data?.length !== 50}
            onClick={() => setOffset((n) => n + 50)}
          >
            Next
          </button>
        </div>
      )}
      <AssistantEntry
        trips={visible.filter((trip) => !trip.role || trip.role === "owner")}
        refresh={reload}
      />
    </main>
  );
}
