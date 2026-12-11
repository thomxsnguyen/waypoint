"use client";
import { useState, type FormEvent } from "react";
import { Modal, ErrorMessage } from "@/components/ui";
import { json, useAPI } from "@/lib/api";
import type { Day, SavedPlace } from "@/lib/types";

type Schedule = {
  visits: { activity_id: string; start_minute: number; end_minute: number }[];
  conflicts: { activity_id: string; reason: string }[];
  travel_minutes: number;
};
type Preview = {
  original: Schedule;
  proposed: Schedule;
  savings_minutes: number | null;
  explanation: string;
  assumptions: string[];
  approval_id: string | null;
};
function clock(minute: number) {
  if (minute < 0) return "Unknown";
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
function minutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
export function OptimizationDialog({
  tripId,
  timezone,
  day,
  places,
  onClose,
  onSaved,
  onRefresh,
}: {
  tripId: string;
  timezone: string;
  day: Day;
  places: SavedPlace[];
  onClose: () => void;
  onSaved: () => void;
  onRefresh: () => void;
}) {
  const api = useAPI();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const base = `/api/v1/trips/${tripId}/days/${day.id}`;
  function name(id: string) {
    const activity = day.activities.find((a) => a.id === id);
    return (
      places.find((p) => p.id === activity?.saved_place_id)?.details?.name ||
      (activity
        ? `Activity ${day.activities.findIndex((a) => a.id === id) + 1} (place details unavailable)`
        : "Activity (refreshing place details)")
    );
  }
  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const start = minutes(String(data.get("start")));
    const end = minutes(String(data.get("end")));
    setPreview(null);
    setError("");
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      setError("Day end must be after day start.");
      return;
    }
    const windows: {
      activity_id: string;
      start_minute: number;
      end_minute: number;
    }[] = [];
    for (const activity of day.activities) {
      const opening = String(data.get(`opening-${activity.id}`) || "");
      const closing = String(data.get(`closing-${activity.id}`) || "");
      if (!opening && !closing) continue;
      if (!opening || !closing || minutes(opening) >= minutes(closing)) {
        setError(
          `Enter both visiting-window bounds, with finish after start, for ${name(activity.id)}.`,
        );
        return;
      }
      windows.push({
        activity_id: activity.id,
        start_minute: minutes(opening),
        end_minute: minutes(closing),
      });
    }
    setBusy(true);
    try {
      setPreview(
        await api<Preview>(
          `${base}/optimization-preview`,
          json("POST", {
            travel_mode: data.get("mode"),
            origin_saved_place_id: data.get("origin"),
            start_minute: start,
            end_minute: end,
            fixed_activity_ids: data.getAll("fixed"),
            visiting_windows: windows,
          }),
        ),
      );
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Could not load the route preview. Your itinerary is unchanged. Check your connection and select Generate preview to retry."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!preview?.approval_id) return;
    setBusy(true);
    setError("");
    try {
      await api(
        `${base}/optimization-apply`,
        json("POST", { approval_id: preview.approval_id }),
      );
      onSaved();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Could not confirm whether the schedule was saved. Review the refreshed itinerary before generating another preview."
          : (e as Error).message,
      );
      setPreview(null);
      onRefresh();
    } finally {
      setBusy(false);
    }
  }
  const [mode, setMode] = useState("WALK");
  const [origin, setOrigin] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("18:00");
  const [brief, setBrief] = useState("");
  const [briefStatus, setBriefStatus] = useState("");

  async function readPreferences() {
    setBusy(true);
    setError("");
    setPreview(null);
    setBriefStatus("");
    try {
      const prefs = await api<{
        mode: string;
        origin: string;
        start: string;
        end: string;
      }>(base + "/route-preferences", json("POST", { brief }));
      let nextOrigin = origin;
      if (prefs.origin) {
        const needle = prefs.origin.trim().toLocaleLowerCase();
        const candidates = places.filter((p) =>
          p.details?.name.toLocaleLowerCase().includes(needle),
        );
        const exact = candidates.filter(
          (p) => p.details?.name.toLocaleLowerCase() === needle,
        );
        const matches = exact.length ? exact : candidates;
        if (matches.length !== 1)
          throw new Error(
            `Choose a saved starting place below. “${prefs.origin}” did not identify one unique place.`,
          );
        nextOrigin = matches[0].id;
      }
      if ((prefs.start || startTime) >= (prefs.end || endTime))
        throw new Error(
          "The requested finish must be after the start. Check the day bounds below.",
        );
      setOrigin(nextOrigin);
      if (prefs.mode) setMode(prefs.mode);
      if (prefs.start) setStartTime(prefs.start);
      if (prefs.end) setEndTime(prefs.end);
      setBriefStatus(
        Object.values(prefs).some(Boolean)
          ? "Review the settings below, then generate your route preview."
          : "No specific mode, origin or time found. Generate a preview to optimize the stops with the current settings.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Optimize this day"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>
        {day.date} · All times in {timezone}
      </p>
      <ErrorMessage message={error} />
      <form
        onSubmit={generate}
        onChange={() => {
          setPreview(null);
          setError("");
        }}
      >
        <fieldset disabled={busy} className="optimization-inputs">
          <details>
            <summary>Describe your route with AI</summary>
            <label>
              Route preferences
              <textarea
                value={brief}
                onChange={(e) => {
                  setBrief(e.target.value);
                  setBriefStatus("");
                }}
                maxLength={500}
                placeholder="Walk from Union Square at 10am and finish by 4pm."
              />
            </label>
            <p className="muted small">
              Include a saved starting place, travel mode or day bounds. The
              preview uses travel-time estimates between your stops.
            </p>
            <button
              type="button"
              className="secondary"
              disabled={!brief.trim()}
              onClick={readPreferences}
            >
              Read preferences
            </button>
            {briefStatus && <p role="status">{briefStatus}</p>}
          </details>
          <label>
            Travel mode
            <select
              name="mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="WALK">Walking</option>
              <option value="DRIVE">Driving (without traffic)</option>
              <option value="TRANSIT">Public transit</option>
            </select>
          </label>
          {mode === "TRANSIT" && (
            <p className="muted small">
              Transit supports up to 10 locations including your starting place,
              within 7 days past or 100 days ahead. It is unavailable on
              daylight-saving transition days.
            </p>
          )}
          <label>
            Starting place
            <select
              name="origin"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
            >
              <option value="">Start at the first activity</option>
              {places.map((p, i) => (
                <option key={p.id} value={p.id}>
                  {p.details?.name ||
                    `Saved place ${i + 1} (details unavailable)`}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">
            With a starting place, day start is your departure time. Return
            travel is not included.
          </p>
          <div className="optimization-columns">
            <label>
              Day start
              <input
                name="start"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </label>
            <label>
              Day end
              <input
                name="end"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </label>
          </div>
          <fieldset>
            <legend>Keep these start times fixed</legend>
            <p className="muted small">
              Unchecked activities can move to a different time.
            </p>
            {day.activities
              .filter((a) => a.start_time)
              .map((a) => (
                <label className="optimization-check" key={a.id}>
                  <input type="checkbox" name="fixed" value={a.id} />
                  {name(a.id)} · {a.start_time}
                </label>
              ))}
            {!day.activities.some((a) => a.start_time) && (
              <p>No saved start times to fix.</p>
            )}
          </fieldset>
          <details>
            <summary>Visiting windows (optional)</summary>
            <p className="muted small">
              Enter times you have checked. Each visit must fit fully within its
              window. These limits apply to this preview only and are not saved
              as opening hours.
            </p>
            {day.activities.map((activity) => (
              <fieldset key={activity.id}>
                <legend>{name(activity.id)}</legend>
                <div className="optimization-columns">
                  <label>
                    Earliest start for {name(activity.id)}
                    <input type="time" name={`opening-${activity.id}`} />
                  </label>
                  <label>
                    Latest finish for {name(activity.id)}
                    <input type="time" name={`closing-${activity.id}`} />
                  </label>
                </div>
              </fieldset>
            ))}
          </details>
          <button type="submit">
            {busy ? "Working…" : "Generate preview"}
          </button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label="Schedule comparison">
          <p>{preview.explanation}</p>
          {preview.savings_minutes !== null && (
            <p>
              <strong>
                {preview.savings_minutes} min estimated travel saved
              </strong>
            </p>
          )}
          <div className="optimization-columns">
            {(
              [
                ["Original order", preview.original],
                ["Proposed schedule", preview.proposed],
              ] as const
            ).map(([title, schedule]) => (
              <section key={title} aria-label={title}>
                <h3>{title}</h3>
                <p className="muted small">
                  Estimated times, including travel and waiting
                </p>
                <p>
                  Travel:{" "}
                  {schedule.travel_minutes < 0
                    ? "Unavailable"
                    : `${schedule.travel_minutes} min`}
                </p>
                <ol>
                  {schedule.visits.map((v) => (
                    <li key={v.activity_id}>
                      <strong>{name(v.activity_id)}</strong>
                      <br />
                      {clock(v.start_minute)} – {clock(v.end_minute)}
                    </li>
                  ))}
                </ol>
                {schedule.conflicts.length > 0 && (
                  <ul className="warning">
                    {schedule.conflicts.map((c, i) => (
                      <li key={i}>
                        {name(c.activity_id)}: {c.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
          <ul className="muted small">
            {preview.assumptions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="small">Travel estimates from Google Maps.</p>
          {preview.approval_id ? (
            <p>
              Apply saves this order and these start times. Approval expires
              after 10 minutes.
            </p>
          ) : (
            <p>
              Resolve the conflicts and generate a new preview before applying.
            </p>
          )}
          <button disabled={busy || !preview.approval_id} onClick={apply}>
            Apply proposed schedule
          </button>
        </section>
      )}
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
      {busy && <p role="status">Working on your schedule…</p>}
    </Modal>
  );
}
