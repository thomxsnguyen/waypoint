"use client";
import { useState } from "react";
import type { Activity, Day, SavedPlace } from "@/lib/types";
import { json, useAPI } from "@/lib/api";

function minuteOfDay(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}
function clock(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
export function DayScenario({
  day,
  places,
  reload,
}: {
  day: Day;
  places: Map<string, SavedPlace>;
  reload: () => void;
}) {
  const api = useAPI();
  const [id, setId] = useState("");
  const [kind, setKind] = useState("delay");
  const [minutes, setMinutes] = useState(15);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const timed = day.activities.filter((a) => a.start_time);
  const stop = timed.find((a) => a.id === id) || timed[0];
  const name = (a: Activity) =>
    places.get(a.saved_place_id)?.details?.name || "Scheduled stop";
  const original = minuteOfDay(stop?.start_time || "00:00");
  const start = original + (kind === "delay" ? minutes : 0);
  const end =
    start + (stop?.duration_minutes || 0) + (kind === "extend" ? minutes : 0);
  const valid =
    Number.isInteger(minutes) && minutes > 0 && minutes <= 240 && end <= 1440;
  const conflicts = timed.filter(
    (a) =>
      a !== stop &&
      minuteOfDay(a.start_time!) < end &&
      minuteOfDay(a.start_time!) + a.duration_minutes > start,
  );
  async function apply() {
    if (!valid || !stop || busy) return;
    setBusy(true);
    try {
      await api(
        "/api/v1/activities/" + stop.id,
        json("PATCH", {
          expected: {
            start_time: stop.start_time,
            duration_minutes: stop.duration_minutes,
          },
          ...(kind === "delay"
            ? { start_time: clock(start) }
            : { duration_minutes: stop.duration_minutes + minutes }),
        }),
      );
      setNotice("Change saved to your day.");
      reload();
    } catch (error) {
      setNotice((error as Error).message);
      reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <details id="simulation" className="scenario panel">
      <summary>Simulate a schedule change</summary>
      {!stop ? (
        <p>Add a stop with a start time to try a scenario.</p>
      ) : (
        <>
          <fieldset disabled={busy} onChange={() => setNotice("")}>
            <label>
              Activity
              <select value={stop.id} onChange={(e) => setId(e.target.value)}>
                {timed.map((a) => (
                  <option key={a.id} value={a.id}>
                    {name(a)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Scenario
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="delay">Arrive later</option>
                <option value="extend">Stay longer</option>
              </select>
            </label>
            <label>
              Extra minutes
              <input
                type="number"
                min="1"
                max="240"
                value={minutes || ""}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </label>
          </fieldset>
          <p aria-live="polite">
            {valid
              ? `Originally ${clock(original)}–${clock(original + stop.duration_minutes)}. Proposed ${clock(start)}–${clock(end)}.`
              : "Choose 1–240 minutes and finish before the end of this day."}
          </p>
          {valid && (
            <p>
              {conflicts.length
                ? "Overlaps with " + conflicts.map(name).join(", ")
                : "No overlap with other scheduled stops."}
            </p>
          )}
          <button
            disabled={!valid || busy || notice === "Change saved to your day."}
            onClick={apply}
          >
            {busy ? "Saving…" : "Apply to this activity"}
          </button>
        </>
      )}
      <p role="status">{notice}</p>
    </details>
  );
}
