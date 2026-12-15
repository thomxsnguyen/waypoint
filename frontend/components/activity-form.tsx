"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { Activity, ActivityInput, Day, SavedPlace } from "@/lib/types";
import { APIError, json, useAPI } from "@/lib/api";
import { ErrorMessage } from "./ui";
export function ActivityForm({
  activity: initial,
  suggestedStart,
  initialPlaceId,
  dayId,
  days,
  places,
  onConflict,
  onSaved,
}: {
  activity?: Activity;
  suggestedStart?: string;
  initialPlaceId?: string;
  dayId: string;
  days?: Day[];
  places: SavedPlace[];
  onConflict?: () => void;
  onSaved: () => void;
}) {
  const api = useAPI();
  // Live data can advance while the traveler types. Keep the exact revision
  // that seeded the form until the traveler explicitly reviews a conflict.
  const [{ activity, draft }, setSnapshot] = useState({
    activity: initial,
    draft:
      initial && suggestedStart
        ? { ...initial, start_time: suggestedStart }
        : initial,
  });
  const dayRemoved = !activity && days && !days.some((d) => d.id === dayId);
  const [conflict, setConflict] = useState(false);
  const latestDay =
    conflict && activity
      ? days?.find((d) => d.activities.some((a) => a.id === activity.id))
      : undefined;
  const latest = latestDay?.activities.find((a) => a.id === activity?.id);
  function review(form: HTMLFormElement) {
    if (!activity || !latest) return;
    const fields = new FormData(form);
    const start = String(fields.get("start_time")) || null;
    const minutes = Number(fields.get("duration_minutes") || 60);
    const nextDay = fields.get("day_id");
    const name = String(fields.get("name") ?? "");
    const notes = String(fields.get("notes") ?? "");
    // Carry forward only the user's changes. For conflicting fields the
    // traveler reviews their own value before explicitly saving again.
    setSnapshot({
      activity: latest,
      draft: {
        ...latest,
        name: name === activity.name ? latest.name : name,
        notes: notes === activity.notes ? latest.notes : notes,
        duration_minutes:
          minutes === activity.duration_minutes
            ? latest.duration_minutes
            : minutes,
        start_time: start === activity.start_time ? latest.start_time : start,
        day_id:
          nextDay && nextDay !== activity.day_id
            ? String(nextDay)
            : latest.day_id,
      },
    });
    setConflict(false);
    setError("");
  }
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
    if (dayRemoved) return;
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const body: Partial<ActivityInput> & { day_id?: string } = {
      name: String(form.get("name") ?? "").trim(),
      start_time: String(form.get("start_time")) || null,
      duration_minutes: Number(form.get("duration_minutes") || 60),
      notes: String(form.get("notes")),
    };
    if (
      activity &&
      form.get("day_id") &&
      form.get("day_id") !== activity.day_id
    )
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
              revision: activity.revision,
              respect_reservations: suggestedStart ? true : undefined,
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
      if (
        activity &&
        e instanceof APIError &&
        (e.status === 409 || e.status === 404)
      ) {
        setConflict(true);
        onConflict?.();
      }
      setError(
        e instanceof APIError && e.status === 404
          ? "This activity was removed or your access changed. Your draft is still here."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      key={activity?.revision}
      className="activity-form"
      onSubmit={submit}
      onChange={() => setDirty(true)}
    >
      <ErrorMessage
        message={
          dayRemoved
            ? "This day was removed. Copy your draft before choosing another day."
            : error
        }
      />
      {latest && latest.revision !== activity?.revision && (
        <section className="conflict-review" aria-label="Latest saved version">
          <strong>Latest saved version</strong>
          <p>
            {latest.name || "Saved place"} · {latestDay?.date} ·{" "}
            {latest.start_time || "Any time"} · {latest.duration_minutes} min
          </p>
          {latest.notes && <p>{latest.notes}</p>}
          <p>We kept your draft below. Review both versions before saving.</p>
          <button
            type="button"
            className="secondary small"
            onClick={(event) => review(event.currentTarget.form!)}
          >
            Combine with my edits
          </button>
        </section>
      )}
      <label>
        Name the activity
        <input
          name="name"
          maxLength={200}
          defaultValue={draft?.name}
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
          <select
            aria-label="Itinerary day"
            name="day_id"
            defaultValue={draft?.day_id || dayId}
          >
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
            defaultValue={draft?.start_time || ""}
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
            defaultValue={draft?.duration_minutes}
          />
        </label>
      </div>
      <label>
        Notes
        <textarea
          name="notes"
          rows={2}
          maxLength={5000}
          defaultValue={draft?.notes}
          placeholder="Add a reminder…"
        />
      </label>
      <button
        disabled={
          busy ||
          dayRemoved ||
          (conflict && !!latest && latest.revision !== activity?.revision)
        }
      >
        {busy ? "Saving…" : activity ? "Save activity" : "Add activity"}
      </button>
    </form>
  );
}
