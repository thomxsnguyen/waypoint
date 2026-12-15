"use client";
import { useEffect, useRef, useState } from "react";
import { ChatHeader, ChatSend } from "./chat-controls";
import { dateLabel, durationLabel } from "@/lib/dates";
import { waypointHelp } from "@/lib/waypoint-help";
import { budgetQuestion } from "@/app/plan/preferences";
import { APIError, json, useAPI } from "@/lib/api";
import type { Activity, Day, SavedPlace } from "@/lib/types";

type Intent = {
  action: "schedule" | "edit" | "help";
  stop: number;
  start: string;
  minutes: number;
};
type DayPlan = {
  approval_id?: string;
  addition?: boolean;
  remove?: Activity[];
  action: "plan";
  day_id: string;
  date: string;
  start: string;
  end: string;
  visits: {
    provider_place_id: string;
    name: string;
    start: string;
    minutes: number;
  }[];
};
type Preview = { plan: DayPlan; replacements: string[] };
type Turn = {
  role: "You" | "Waypoint";
  text: string;
  preview?: Preview;
  private?: boolean;
};

function PlanPreview({ plan, replacements }: Preview) {
  return (
    <div className="chat-plan">
      <strong>{plan.addition ? "Suggested stop" : "Proposed day"}</strong>
      <small>{dateLabel(plan.date)} · {plan.start}–{plan.end}</small>
      {replacements.length > 0 && (
        <p>This would replace {replacements.join(", ")}.</p>
      )}
      <ol>
        {plan.visits.map((v, i) => (
          <li key={i}>
            <time>{v.start}</time>
            <div>{v.name}<small>{durationLabel(v.minutes)}</small></div>
          </li>
        ))}
      </ol>
      <small>Places from Google Maps · Visit times are estimates.</small>
    </div>
  );
}

type StopSnapshot = Pick<
  Activity,
  "day_id" | "name" | "notes" | "start_time" | "duration_minutes"
>;
type Proposal = {
  revision: number;
  before: StopSnapshot;
  id: string;
  patch: { start_time?: string; duration_minutes?: number };
};
export function TripAssistant({
  tripId,
  day,
  places,
  reload,
  onPlanSaved,
  tripName,
  onDismiss,
}: {
  tripName?: string;
  onDismiss?: () => void;
  tripId: string;
  day: Day;
  places: SavedPlace[];
  reload: () => void;
  onPlanSaved: (id: string) => void;
}) {
  const api = useAPI();
  const [open, setOpen] = useState(Boolean(onDismiss));
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [history, setHistory] = useState<{
    revision: number;
    id: string;
    before: StopSnapshot;
    after: StopSnapshot;
    undone: boolean;
  } | null>(null);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [previous, setPrevious] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, open, busy]);
  function close() {
    onDismiss?.();
    setOpen(false);
    launcher.current?.focus();
  }
  function reply(text: string, preview?: Preview) {
    setTurns((t) => [...t, { role: "Waypoint", text, preview }]);
  }
  async function ask(message: string) {
    if (!message || busy) return;
    if (
      /^(yes|yes please|confirm|apply it|add it|save it)[.! ]*$/i.test(message)
    ) {
      setDraft("");
      setTurns((t) => [...t, { role: "You", text: message }]);
      if (plan || proposal) await apply();
      else
        reply(
          "There’s no proposed change to confirm yet. What would you like to add or change on this day?",
        );
      return;
    }
    setBusy(true);
    setDraft("");
    const recallBudget = budgetQuestion.test(message);
    if (!recallBudget) {
      setPlan(null);
      setProposal(null);
    }
    setTurns((t) => [...t, { role: "You", text: message, private: recallBudget }]);
    const names = day.activities.map(
      (a, i) =>
        a.name || places.find((p) => p.id === a.saved_place_id)?.details?.name ||
        `Stop ${i + 1}`,
    );
    try {
      const help = waypointHelp(message);
      if (help && !recallBudget) {
        reply(help);
        return;
      }
      const result = await api<
        Intent | DayPlan | { action: "reply"; reply: string; private?: boolean }
      >(
        `/api/v1/trips/${tripId}/days/${day.id}/assistant`,
        json("POST", {
          message,
          names,
          ids: day.activities.map((a) => a.id),
          previous,
          history: turns
            .filter((turn) => !turn.private)
            .slice(-6)
            .map((t) => t.role + ": " + t.text.slice(0, 500)),
        }),
      );
      if (result.action === "reply") {
        setTurns((t) => [
          ...t,
          { role: "Waypoint", text: result.reply, private: result.private },
        ]);
        return;
      }
      if (result.action === "plan") {
        const replacements = (result.remove ?? []).map(
          (a) => names[day.activities.findIndex((item) => item.id === a.id)] || a.name || "an existing stop",
        );
        reply(
          [
            `${result.addition ? "Suggested stop" : "Proposed day"} · ${result.date} · ${result.start}–${result.end}`,
            ...(replacements.length ? ["Replace: " + replacements.join(", ")] : []),
            ...result.visits.map(
              (v) => `${v.start} · ${v.name} · ${durationLabel(v.minutes)}`,
            ),
            "Places from Google Maps. Visit times are estimates. Reply “yes” to save this suggestion.",
          ].join("\n"),
          { plan: result, replacements },
        );
        setPlan(result);
        return;
      }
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
        setProposal({
          revision: target.revision,
          id: target.id,
          patch,
          before: {
            day_id: target.day_id,
            name: target.name,
            notes: target.notes,
            start_time: target.start_time,
            duration_minutes: target.duration_minutes,
          },
        });
      } else if (result.action === "schedule") {
        const lines = day.activities.flatMap((a, i) =>
          !target || i === index
            ? [
                `${i + 1}. ${names[i]} · ${a.start_time || "Flexible start"} · ${durationLabel(a.duration_minutes)}`,
              ]
            : [],
        );
        reply(
          lines.join("\n") || "There are no stops scheduled for this day yet.",
        );
      } else
        reply(
          "I can suggest a new stop, show your schedule, or change an existing visit’s time or duration. Try “Make the first stop 45 minutes.”",
        );
    } catch (error) {
      reply((error as Error).message);
      setDraft(message);
    } finally {
      setBusy(false);
    }
  }
  function changeFailed(error: unknown) {
    if (error instanceof APIError && (error.status === 409 || error.status === 404)) {
      setProposal(null);
      setPlan(null);
      setHistory(null);
      reload();
    }
    reply((error as Error).message);
  }
  async function apply() {
    if ((!proposal && !plan) || busy) return;
    setBusy(true);
    try {
      if (plan) {
        await api(
          `/api/v1/days/${plan.day_id}/assistant-plan`,
          json(
            "POST",
            plan.approval_id
              ? {
                  approval_id: plan.approval_id,
                  idempotency_key: plan.approval_id,
                }
              : { visits: plan.visits, remove: plan.remove },
          ),
        );
        setPlan(null);
        setHistory(null);
        reply(`I saved ${plan.visits.length} ${plan.visits.length === 1 ? "stop" : "stops"} for ${dateLabel(plan.date)}.`);
        onPlanSaved(plan.day_id);
        return;
      }
      if (!proposal) return;
      const saved = await api<Activity>(
        `/api/v1/activities/${proposal.id}`,
        json("PATCH", {
          ...proposal.patch,
          revision: proposal.revision,
          respect_reservations: true,
          expected: proposal.before,
        }),
      );
      setHistory({
        revision: saved.revision,
        id: proposal.id,
        before: proposal.before,
        after: { ...proposal.before, ...proposal.patch },
        undone: false,
      });
      setProposal(null);
      reply("Saved to your itinerary.");
      reload();
    } catch (error) {
      changeFailed(error);
    } finally {
      setBusy(false);
    }
  }
  async function reverseEdit() {
    if (!history || busy) return;
    setBusy(true);
    const { before, after, undone, id } = history;
    const timing = undone ? after : before;
    try {
      const saved = await api<Activity>(
        "/api/v1/activities/" + id,
        json("PATCH", {
          revision: history.revision,
          start_time: timing.start_time,
          duration_minutes: timing.duration_minutes,
          respect_reservations: true,
          expected: undone ? before : after,
        }),
      );
      setHistory({ ...history, revision: saved.revision, undone: !undone });
      reply(undone ? "Edit restored." : "Previous timing restored.");
      reload();
    } catch (error) {
      changeFailed(error);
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
        <span>
          Ask<span className="assistant-name"> Waypoint</span>
        </span>
      </button>
      {open && (
        <section
          id="trip-assistant"
          aria-label="Trip assistant"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <ChatHeader
            context={[
              tripName,
              dateLabel(day.date, {
                weekday: "short",
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
            ]
              .filter(Boolean)
              .join(" · ")}
            close={close}
          />
          <div
            className="assistant-log"
            ref={log}
            role="log"
            aria-live="polite"
          >
            {!turns.length && (
              <div className="chat-start">
                <h3>How can I help with your day?</h3>
                <p>Ask about your day or tell me what you’d like to change.</p>
                <div className="chat-prompts">
                  {["Show my schedule", "Find a café nearby"].map((prompt) => (
                    <button key={prompt} onClick={() => void ask(prompt)}>
                      {prompt}
                      <span aria-hidden="true">↗</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className="chat-turn" data-role={t.role}>
                <small>{t.role}</small>
                {t.preview ? (
                  <>
                    <PlanPreview {...t.preview} />
                    {plan === t.preview.plan && !busy && (
                      <p>Does this look right? Reply “yes” to save it.</p>
                    )}
                  </>
                ) : <p>{t.text}</p>}
              </div>
            ))}
            {(proposal || plan) && (
              <button disabled={busy} onClick={apply}>
                {plan
                  ? plan.addition
                    ? "Add to itinerary"
                    : "Save day to itinerary"
                  : "Apply change"}
              </button>
            )}
            {history && !plan && !proposal && (
              <button
                className="secondary small"
                disabled={busy}
                onClick={reverseEdit}
              >
                {history.undone ? "Redo timing edit" : "Undo timing edit"}
              </button>
            )}
            {busy && (
              <div className="chat-thinking" role="status">
                Waypoint is working on it
                <span aria-hidden="true"><i /><i /><i /></span>
              </div>
            )}
          </div>
          <form
            aria-label="Send a message"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft.trim());
            }}
          >
            <textarea
              aria-label="Message Waypoint"
              ref={input}
              rows={1}
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Message Waypoint…"
            />
            <ChatSend disabled={busy || !draft.trim()} />
          </form>
        </section>
      )}
    </>
  );
}
