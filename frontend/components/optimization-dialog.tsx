"use client";
import { useState, type FormEvent } from "react";
import { Modal, ErrorMessage } from "@/components/ui";
import { json, useAPI, useResource } from "@/lib/api";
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
function focusRouteHeading(element: HTMLHeadingElement | null) {
  element?.focus();
}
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
  const capability = useResource<{ enabled: boolean }>(
    `/api/v1/trips/${tripId}/suggestions`,
  );
  const manual = capability.data?.enabled === false;
  const [resolved, setResolved] = useState({
    mode: "WALK",
    origin: "",
    start: "09:00",
    end: "18:00",
  });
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
    setPreview(null);
    setError("");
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
      const settings = await resolveSettings();
      const start = minutes(settings.start);
      const end = minutes(settings.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
        throw new Error("Day end must be after day start.");
      }
      setResolved(settings);
      setPreview(
        await api<Preview>(
          `${base}/optimization-preview`,
          json("POST", {
            travel_mode: settings.mode,
            origin_saved_place_id: settings.origin,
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
  async function resolveSettings() {
    if (manual || !brief.trim())
      return { mode, origin, start: startTime, end: endTime };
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
          `Use the full name of one saved place in your request. “${prefs.origin}” did not identify one unique place.`,
        );
      nextOrigin = matches[0].id;
    }
    if (!Object.values(prefs).some(Boolean)) {
      throw new Error(
        "Try a saved starting place, a travel mode or a time, or leave the request blank to preview your route.",
      );
    }
    return {
      mode: prefs.mode || mode,
      origin: nextOrigin,
      start: prefs.start || startTime,
      end: prefs.end || endTime,
    };
  }
  return (
    <Modal
      title="Optimize this day"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p className="route-context">
        <strong>
          {new Intl.DateTimeFormat("en", {
            month: "short",
            day: "numeric",
            weekday: "short",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(day.date + "T12:00:00Z"))}
        </strong>
        <span>
          {day.activities.length}{" "}
          {day.activities.length === 1 ? "stop" : "stops"}
        </span>
        <span>{timezone.replaceAll("_", " ")}</span>
      </p>
      <ErrorMessage message={error} />
      <form
        onSubmit={generate}
        onChange={() => {
          setPreview(null);
          setError("");
        }}
      >
        <fieldset
          disabled={busy || capability.loading}
          className="optimization-inputs"
        >
          {manual ? (
            <>
              {" "}
              <label>
                How are you getting around?
                <select
                  name="mode"
                  aria-label="How are you getting around? Travel mode"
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
                  Transit supports up to 10 locations including your starting
                  place, within 7 days past or 100 days ahead. It is unavailable
                  on daylight-saving transition days.
                </p>
              )}
              <label>
                Where are you starting?
                <select
                  name="origin"
                  aria-label="Where are you starting? Starting place"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                >
                  <option value="">My first planned stop</option>
                  {places.map((p, i) => (
                    <option key={p.id} value={p.id}>
                      {p.details?.name ||
                        `Saved place ${i + 1} (details unavailable)`}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <div className="route-prompt">
              <label htmlFor="route-request">
                How would you like to spend the day?
              </label>
              <textarea
                id="route-request"
                rows={3}
                maxLength={500}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                aria-describedby="route-defaults"
                placeholder={`Walk from ${places.find((p) => p.details?.name)?.details?.name || "my first stop"} at 10am and finish by 4pm.`}
              />
              <small id="route-defaults">
                Leave blank to walk from your first stop, {startTime}–{endTime}.
              </small>
            </div>
          )}
          <details>
            <summary>Day hours and fixed appointments</summary>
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
            {day.activities.some((a) => a.start_time) && (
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
              </fieldset>
            )}
          </details>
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
          <div className="route-actions">
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="route-submit">
              {busy ? "Working…" : "Generate preview"}
            </button>
          </div>
        </fieldset>
      </form>
      {preview && (
        <section aria-label="Schedule comparison">
          <h3 tabIndex={-1} ref={focusRouteHeading}>
            Your route preview
          </h3>
          <p>
            {resolved.mode === "WALK"
              ? "Walking"
              : resolved.mode === "DRIVE"
                ? "Driving"
                : "Public transit"}{" "}
            · {resolved.start}–{resolved.end} ·{" "}
            {resolved.origin
              ? places.find((p) => p.id === resolved.origin)?.details?.name ||
                "Selected starting place"
              : "From your first planned stop"}
          </p>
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
      {busy && <p role="status">Working on your schedule…</p>}
    </Modal>
  );
}
