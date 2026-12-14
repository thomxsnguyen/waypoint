"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { Activity, ActivityInput, Day, SavedPlace } from "@/lib/types";
import { json, useAPI } from "@/lib/api";
import { ErrorMessage } from "./ui";
export function ActivityForm({
  activity,
  initialPlaceId,
  dayId,
  days,
  places,
  onSaved,
}: {
  activity?: Activity;
  initialPlaceId?: string;
  dayId: string;
  days?: Day[];
  places: SavedPlace[];
  onSaved: () => void;
}) {
  const api = useAPI();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const body: Partial<ActivityInput> & { day_id?: string } = {
      name: String(form.get("name") ?? "").trim(),
      start_time: String(form.get("start_time")) || null,
      duration_minutes: Number(form.get("duration_minutes") || 60),
      notes: String(form.get("notes")),
    };
    if (activity && form.get("day_id") && form.get("day_id") !== dayId)
      body.day_id = String(form.get("day_id"));
    if (!activity)
      body.saved_place_id = String(form.get("saved_place_id") ?? "");
    try {
      await api(
        activity
          ? `/api/v1/activities/${activity.id}`
          : `/api/v1/days/${dayId}/activities`,
        activity
          ? json("PATCH", {
              ...body,
              expected: {
                name: activity.name,
                start_time: activity.start_time,
                duration_minutes: activity.duration_minutes,
                notes: activity.notes,
                day_id: activity.day_id,
              },
            })
          : json("POST", body),
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="activity-form"
      onSubmit={submit}
      onChange={() => setDirty(true)}
    >
      <ErrorMessage message={error} />
      <label>
        Name the activity
        <input
          name="name"
          maxLength={200}
          defaultValue={activity?.name}
          placeholder={
            places.find(
              (p) => p.id === (activity?.saved_place_id || initialPlaceId),
            )?.details?.name || "e.g. Lunch with friends"
          }
        />
      </label>
      {!activity && places.length > 0 && (
        <details open={Boolean(initialPlaceId)}>
          <summary>Link a saved place</summary>
          <select
            aria-label="Saved place"
            name="saved_place_id"
            defaultValue={initialPlaceId || ""}
          >
            <option value="">No place linked</option>
            {places.map((p, i) => (
              <option value={p.id} key={p.id}>
                {p.details?.name ||
                  `Saved place ${i + 1} (details unavailable)`}
              </option>
            ))}
          </select>
        </details>
      )}
      {activity && days && days.length > 1 && (
        <label>
          Itinerary day
          <select aria-label="Itinerary day" name="day_id" defaultValue={dayId}>
            {days.map((d, i) => (
              <option key={d.id} value={d.id}>
                Day {i + 1} · {d.date}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="form-grid">
        <label>
          Start time
          <input
            name="start_time"
            type="time"
            defaultValue={activity?.start_time || ""}
          />
        </label>
        <label>
          Duration (minutes)
          <input
            name="duration_minutes"
            type="number"
            min={1}
            max={1440}
            placeholder="60 min by default"
            defaultValue={activity?.duration_minutes}
          />
        </label>
      </div>
      <label>
        Notes
        <textarea
          name="notes"
          rows={2}
          maxLength={5000}
          defaultValue={activity?.notes}
          placeholder="Add a reminder…"
        />
      </label>
      <button disabled={busy}>
        {busy ? "Saving…" : activity ? "Save activity" : "Add activity"}
      </button>
    </form>
  );
}
