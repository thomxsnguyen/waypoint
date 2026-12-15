"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { planKey } from "@/lib/landing-plan";
import type { Trip } from "@/lib/types";

export function PlanOpenDays({ trip }: { trip: Trip }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState(false);
  if (params.get("planning") !== "1") return null;
  return (
    <div className="plan-bookings">
      <p>
        Waypoint keeps days you’ve already planned and leaves room for bookings
        timed in your trip’s time zone. Check imported flights against the plan.
        Airport-local times don’t block activities.
      </p>
      <button
        onClick={() => {
          try {
            sessionStorage.setItem(
              planKey,
              JSON.stringify({
                tripId: trip.id,
                brief: { destination: trip.destination },
              }),
            );
            router.push("/trips/plan");
          } catch {
            setError(true);
          }
        }}
      >
        Plan open days ↗
      </button>
      {error && (
        <p role="alert">
          Enable browser storage to continue. Your trip is saved.
        </p>
      )}
    </div>
  );
}
