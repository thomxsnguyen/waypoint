"use client";
import Link from "next/link";
import { useState } from "react";
import { useResource } from "@/lib/api";
import type { Trip } from "@/lib/types";
import { ErrorMessage } from "./ui";

export function ChooseTrip({ saved = false }: { saved?: boolean }) {
  const [offset, setOffset] = useState(0);
  const trips = useResource<Trip[]>(`/api/v1/trips?offset=${offset}`);
  return (
    <main className="container">
      <Link className="back-link" href="/trips">
        ← My trips
      </Link>
      <h1>{saved ? "Saved places" : "Explore"}</h1>
      <p>
        Choose a trip to{" "}
        {saved
          ? "open its saved places."
          : "discover places near your destination."}
      </p>
      <ErrorMessage message={trips.error} retry={trips.reload} />
      {trips.loading && <p role="status">Loading trips…</p>}
      {trips.data?.map((trip) => (
        <Link
          className="panel day-summary"
          key={trip.id}
          href={`/trips/${trip.id}/itinerary?places=${saved ? "saved" : "search"}#discover`}
        >
          <strong>{trip.name}</strong>
          <span>{trip.destination}</span>
        </Link>
      ))}
      {trips.data?.length === 0 && (
        <Link className="button" href="/plan">
          Start planning
        </Link>
      )}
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
