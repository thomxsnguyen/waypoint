"use client";
import { dateLabel } from "@/lib/dates";
import styles from "./plan.module.css";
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
  const [destination, setDestination] = useState("");
  const [progress, setProgress] = useState<{
    day: number;
    date: string;
    total: number;
    completed: number;
  }>();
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
        setDestination(b.destination);
        if (!draft.tripId) {
          const description = [
            b.origin && `Traveling from ${b.origin} to ${b.destination}.`,
            `Party of ${b.travelers}.`,
            b.companion && `Traveling with: ${b.companion}.`,
            draft.preferences?.trim(),
          ]
            .filter(Boolean)
            .join(" ");
          if (!draft.requestId) {
            draft.requestId = crypto.randomUUID();
            sessionStorage.setItem(planKey, JSON.stringify(draft));
          }
          const trip = await api<Trip>(
            "/api/v1/trips",
            json("POST", {
              request_id: draft.requestId,
              budget_cents: draft.budgetCents,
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
        if (draft.bookingsFirst) {
          sessionStorage.removeItem(planKey);
          router.replace(`/trips/${draft.tripId}/organizer?planning=1`);
          return;
        }
        const days = await api<Day[]>(`/api/v1/trips/${draft.tripId}/days`);
        let completed = days.filter((day) => day.activities.length > 0).length;
        for (const [i, day] of days.entries()) {
          if (!mounted.current) return;
          if (day.activities.length) continue;
          setProgress({
            day: i + 1,
            date: day.date,
            total: days.length,
            completed,
          });
          await api(
            `/api/v1/trips/${draft.tripId}/days/${day.id}/generate-plan`,
            json("POST", {}),
          );
          completed++;
        }
        if (!mounted.current) return;
        setProgress({
          day: days.length,
          date: "",
          total: days.length,
          completed,
        });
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
  const done = progress && progress.completed === progress.total;
  return (
    <main className={styles.page}>
      <section className={styles.content}>
        <p className={styles.label}>{destination || "Waypoint"}</p>
        <h1>
          Your <span>itinerary</span>
        </h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <div className="actions">
              <button
                onClick={() => {
                  setProgress(undefined);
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
          <>
            <div
              className={styles.track}
              role="progressbar"
              aria-label="Days planned"
              aria-valuemax={progress?.total}
              aria-valuenow={progress?.completed}
            >
              <div
                className={styles.fill}
                style={{
                  width: progress?.total
                    ? `${(progress.completed / progress.total) * 100}%`
                    : "0%",
                }}
              />
            </div>
            <div role="status" aria-atomic="true">
              <p key={progress?.date} className={styles.status}>
                {done ? (
                  "Opening your itinerary…"
                ) : progress ? (
                  <>
                    <strong>
                      Planning day {progress.day} of {progress.total}
                    </strong>
                    <span>
                      {dateLabel(progress.date, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                  </>
                ) : (
                  "Preparing your itinerary…"
                )}
              </p>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
