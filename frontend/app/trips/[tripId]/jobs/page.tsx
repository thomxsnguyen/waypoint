"use client";
import { useEffect, useState, type FormEvent } from "react";
import { json, useAPI, useResource } from "@/lib/api";
import { useTrip } from "@/components/trip-context";

type Job = { id: string; kind: string; status: string; detail: string };
const labels: Record<string, string> = {
  generate: "Generate itinerary",
  optimize: "Optimize walking route",
  gmail: "Import Gmail reservation",
};
export default function JobsPage() {
  const { trip } = useTrip();
  const base = `/api/v1/trips/${trip.id}`;
  const api = useAPI();
  const { data, error, loading, reload } = useResource<{
    enabled: boolean;
    jobs: Job[];
  }>(base + "/jobs");
  const days = useResource<{ id: string; date: string }[]>(base + "/days");
  const [kind, setKind] = useState("generate");
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [retry, setRetry] = useState<{ payload: string; id: string } | null>(
    null,
  );
  const pending = data?.jobs.some((job) => job.status === "queued");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(reload, 2500);
    return () => clearInterval(timer);
  }, [pending, reload]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.currentTarget));
    const encoded = JSON.stringify(payload);
    const id = retry?.payload === encoded ? retry.id : crypto.randomUUID();
    setRetry({ payload: encoded, id });
    setBusy(true);
    setIssue("");
    try {
      await api(base + "/jobs", json("POST", { ...payload, request_id: id }));
      setRetry(null);
      reload();
    } catch (err) {
      setIssue((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Background planning</h2>
      {loading && <p role="status">Loading planning tasks…</p>}
      {(error || issue || days.error) && (
        <p role="alert">{error || issue || days.error}</p>
      )}
      {data?.enabled && (
        <form onSubmit={submit}>
          <label>
            Task
            <select
              name="kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {Object.entries(labels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {kind === "generate" && (
            <p>
              Distribute unscheduled saved places across empty days. Existing
              activities stay in place.
            </p>
          )}
          {kind === "optimize" && (
            <>
              <p>
                Reschedule this day for walking between 09:00 and 18:00.
                Existing start times are fixed.
              </p>
              <label>
                Day
                <select required name="day">
                  {days.data?.map((d) => (
                    <option value={d.id} key={d.id}>
                      {d.date}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {kind === "gmail" && (
            <>
              <p>
                Use the subject of one message from your connected Google
                account as the reservation name.
              </p>
              <label>
                Gmail API message ID
                <input name="message_id" required pattern="[0-9a-fA-F]{1,64}" />
              </label>
              <label>
                Travel date
                <input
                  name="date"
                  type="date"
                  required
                  defaultValue={trip.start_date}
                />
              </label>
              <label>
                Reservation type
                <select name="category">
                  <option>Hotel</option>
                  <option>Flight</option>
                  <option>Activity</option>
                </select>
              </label>
            </>
          )}
          <button disabled={busy}>{busy ? "Submitting…" : "Queue task"}</button>
        </form>
      )}
      {data && !data.enabled && (
        <p>Background planning is unavailable in this deployment.</p>
      )}
      {Boolean(data?.jobs.length) && (
        <>
          <h3>Recent tasks</h3>
          <ul aria-live="polite">
            {data?.jobs.map((j) => (
              <li key={j.id}>
                <strong>{labels[j.kind]}</strong> · {j.status} {j.detail}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
