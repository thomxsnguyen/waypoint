"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { json, useAPI } from "@/lib/api";
import type { Day, SavedPlace } from "@/lib/types";

type Intent = {
  action: "schedule" | "edit" | "help";
  stop: number;
  start: string;
  minutes: number;
};
type Turn = { role: "You" | "Waypoint"; text: string };
type Proposal = {
  id: string;
  patch: { start_time?: string; duration_minutes?: number };
};
export function TripAssistant({
  tripId,
  day,
  places,
  reload,
}: {
  tripId: string;
  day: Day;
  places: SavedPlace[];
  reload: () => void;
}) {
  const api = useAPI();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [previous, setPrevious] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, open]);
  function close() {
    setOpen(false);
    launcher.current?.focus();
  }
  function reply(text: string) {
    setTurns((t) => [...t, { role: "Waypoint", text }]);
  }
  async function ask(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    setBusy(true);
    setDraft("");
    setProposal(null);
    setTurns((t) => [...t, { role: "You", text: message }]);
    const names = day.activities.map(
      (a, i) =>
        places.find((p) => p.id === a.saved_place_id)?.details?.name ||
        `Stop ${i + 1}`,
    );
    try {
      const result = await api<Intent>(
        `/api/v1/trips/${tripId}/days/${day.id}/assistant`,
        json("POST", {
          message,
          names,
          ids: day.activities.map((a) => a.id),
          previous,
        }),
      );
      const index = result.stop - 1;
      const target = day.activities[index];
      if (target) setPrevious(target.id);
      if (result.action === "edit" && target) {
        const patch: Proposal["patch"] = {};
        const changes = [];
        if (result.start) {
          patch.start_time = result.start;
          changes.push(
            `Start: ${target.start_time || "unscheduled"} → ${result.start}`,
          );
        }
        if (result.minutes) {
          patch.duration_minutes = result.minutes;
          changes.push(
            `Duration: ${target.duration_minutes} → ${result.minutes} min`,
          );
        }
        reply([names[index], ...changes].join("\n"));
        setProposal({ id: target.id, patch });
      } else if (result.action === "schedule") {
        const lines = day.activities.flatMap((a, i) =>
          !target || i === index
            ? [
                `${i + 1}. ${names[i]} · ${a.start_time || "Flexible start"} · ${a.duration_minutes} min`,
              ]
            : [],
        );
        reply(
          lines.join("\n") || "There are no stops scheduled for this day yet.",
        );
      } else
        reply(
          "I can show this day’s schedule or change one stop’s start time or duration. Try “Make the first stop 45 minutes.”",
        );
    } catch (error) {
      reply((error as Error).message);
      setDraft(message);
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!proposal || busy) return;
    setBusy(true);
    try {
      await api(
        `/api/v1/activities/${proposal.id}`,
        json("PATCH", proposal.patch),
      );
      setProposal(null);
      reply("Saved to your itinerary.");
      reload();
    } catch (error) {
      reply((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="assistant-launcher"
        ref={launcher}
        aria-expanded={open}
        aria-controls="trip-assistant"
        onClick={() => (open ? close() : setOpen(true))}
      >
        Ask Waypoint
      </button>
      {open && (
        <section
          id="trip-assistant"
          aria-label="Trip assistant"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <header>
            <div>
              <strong>Ask Waypoint</strong>
              <small>{day.date} · Day assistant</small>
            </div>
            <button
              className="icon-button"
              aria-label="Close assistant"
              onClick={close}
            >
              ×
            </button>
          </header>
          <div
            className="assistant-log"
            ref={log}
            role="log"
            aria-live="polite"
          >
            {!turns.length && (
              <p>
                Ask what’s planned, or change a stop. Try “Move my first stop to
                10am.”
              </p>
            )}
            {turns.map((t, i) => (
              <p key={i} data-role={t.role}>
                <small>{t.role}</small>
                {t.text}
              </p>
            ))}
            {proposal && (
              <button disabled={busy} onClick={apply}>
                Apply change
              </button>
            )}
            {busy && <small role="status">Working…</small>}
          </div>
          <form onSubmit={ask}>
            <textarea
              aria-label="Message Waypoint"
              ref={input}
              rows={2}
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about this day…"
            />
            <button disabled={busy || !draft.trim()}>Send</button>
          </form>
        </section>
      )}
    </>
  );
}
