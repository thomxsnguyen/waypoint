"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { json, useAPI } from "@/lib/api";
import type { Day, Trip } from "@/lib/types";
import { planKey, type PlanDraft } from "@/lib/landing-plan";

export default function GeneratePlan() {
  const api = useAPI(),
    router = useRouter();
  const run = useRef(false);
  const mounted = useRef(false);
  const [status, setStatus] = useState("Preparing your itinerary…");
  const [error, setError] = useState("");
  const [tripId, setTripId] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    mounted.current = true;
    async function generate() {
      if (run.current) return;
      run.current = true;
      try {
        const raw = sessionStorage.getItem(planKey);
        if (!raw)
          throw new Error(
            "Start on the trip planner to choose your destination and dates.",
          );
        const draft: PlanDraft = JSON.parse(raw);
        const b = draft.brief;
        const description = `Traveling from ${b.origin} to ${b.destination}. Party of ${b.travelers}. Traveling with: ${b.companion}. ${draft.preferences?.trim() || ""}`.trim();
        if (!draft.tripId) {
          const trip = await api<Trip>(
            "/api/v1/trips",
            json("POST", {
              name: b.destination + " trip",
              destination: b.destination,
              start_date: b.start,
              end_date: b.end,
              timezone: b.timezone,
              description,
            }),
          );
          draft.tripId = trip.id;
          sessionStorage.setItem(planKey, JSON.stringify(draft));
        }
        if (!mounted.current) return;
        setTripId(draft.tripId);
        const days = await api<Day[]>(`/api/v1/trips/${draft.tripId}/days`);
        for (const [i, day] of days.entries()) {
          if (!mounted.current) return;
          if (day.activities.length) continue;
          setStatus(`Planning day ${i + 1} of ${days.length} · ${day.date}`);
          await api(
            `/api/v1/trips/${draft.tripId}/days/${day.id}/generate-plan`,
            json("POST", {}),
          );
        }
        if (!mounted.current) return;
        sessionStorage.removeItem(planKey);
        router.replace(`/trips/${draft.tripId}/itinerary`);
      } catch (e) {
        if (mounted.current) setError((e as Error).message);
      } finally {
        run.current = false;
      }
    }
    void generate();
    return () => {
      mounted.current = false;
    };
  }, [api, router, attempt]);
  return (
    <main className="container">
      <section className="panel" style={{ padding: "clamp(2rem,6vw,5rem)" }}>
        <h1>Your itinerary</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <div className="actions">
              <button
                onClick={() => {
                  setError("");
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
              <Link href={tripId ? `/trips/${tripId}/itinerary` : "/plan"}>
                {tripId ? "View your trip" : "Return to planner"}
              </Link>
            </div>
          </>
        ) : (
          <p role="status">{status}</p>
        )}
      </section>
    </main>
  );
}
