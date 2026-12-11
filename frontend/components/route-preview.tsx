"use client";
import { useState } from "react";
import type { MapActivity } from "./day-map";
import type { Day } from "@/lib/types";

function kilometers(a: MapActivity, b: MapActivity) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function length(stops: MapActivity[]) {
  return stops.reduce(
    (sum, stop, i) => (i ? sum + kilometers(stops[i - 1], stop) : sum),
    0,
  );
}
export function RoutePreview({
  day,
  markers,
  busy,
  save,
}: {
  day: Day;
  markers: MapActivity[];
  busy: boolean;
  save: (ids: string[]) => void;
}) {
  const [locked, setLocked] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const fixed = new Set([
    ...locked,
    ...day.activities.filter((a) => a.start_time).map((a) => a.id),
  ]);
  const complete =
    markers.length === day.activities.length && markers.length > 2;
  const route = [...markers];
  if (complete && preview) {
    for (let i = 1; i < route.length; i++) {
      if (fixed.has(route[i].activityId)) continue;
      let next = i;
      for (let j = i + 1; j < route.length; j++) {
        if (
          !fixed.has(route[j].activityId) &&
          kilometers(route[i - 1], route[j]) <
            kilometers(route[i - 1], route[next])
        )
          next = j;
      }
      [route[i], route[next]] = [route[next], route[i]];
    }
  }
  const before = length(markers),
    after = length(route);
  const improved = after < before - 0.001;
  return (
    <details className="scenario panel">
      <summary>Compare walking routes</summary>
      {!complete ? (
        <p>
          Add at least three stops with mapped locations to compare their order.
        </p>
      ) : (
        <>
          <p>
            The first stop and timed visits keep their positions. Select any
            other stops to keep in place.
          </p>
          {markers.map((m, i) => (
            <label className="route-lock" key={m.activityId}>
              <input
                type="checkbox"
                disabled={i === 0 || day.activities[i].start_time !== null}
                checked={i === 0 || fixed.has(m.activityId)}
                onChange={(e) => {
                  setPreview(false);
                  setLocked(
                    e.target.checked
                      ? [...locked, m.activityId]
                      : locked.filter((id) => id !== m.activityId),
                  );
                }}
              />
              {m.name}
            </label>
          ))}
          <button className="secondary" onClick={() => setPreview(true)}>
            Compare stop orders
          </button>
          {preview && (
            <div aria-live="polite">
              <p>
                {markers.length} stops · Current order {before.toFixed(1)} km ·
                Proposed order {Math.min(before, after).toFixed(1)} km
              </p>
              <p>
                Straight-line distances between stops. Walking estimates assume
                4 km/h.
              </p>
              {improved ? (
                <>
                  <ol>
                    {route.map((m) => (
                      <li key={m.activityId}>{m.name}</li>
                    ))}
                  </ol>
                  <p>
                    Estimated walking time saved:{" "}
                    {Math.round((before - after) * 15)} min
                  </p>
                  <button
                    disabled={busy}
                    onClick={() => save(route.map((m) => m.activityId))}
                  >
                    Apply stop order
                  </button>
                </>
              ) : (
                <p>No shorter order found with these fixed stops.</p>
              )}
            </div>
          )}
        </>
      )}
    </details>
  );
}
