"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext, useEffect, useRef, useState } from "react";
import { APIContext, json, useResource } from "@/lib/api";
import { waypointHelp } from "@/lib/waypoint-help";
import type { Trip, Day, SavedPlace } from "@/lib/types";
import { ChatHeader, ChatSend } from "./chat-controls";
import { TripAssistant } from "./trip-assistant";

export function PublicAssistant() {
  const path = usePathname();
  return path === "/" ||
    path === "/plan" ||
    path === "/trips" ||
    path.startsWith("/trips/") ? null : (
    <AssistantEntry />
  );
}

export function AssistantEntry({
  trip,
  trips,
  refresh,
}: {
  trip?: Trip;
  trips?: Trip[];
  refresh?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Trip | null>(null);
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const api = useContext(APIContext);
  type DraftTrip = {
    action: "create" | "reply";
    reply: string;
    destination: string;
    start_date: string;
    end_date: string;
    timezone: string;
  };
  const [pending, setPending] = useState<
    (DraftTrip & { requestId: string }) | null
  >(null);
  const [created, setCreated] = useState<Trip | null>(null);
  const [planningInterrupted, setPlanningInterrupted] = useState(false);
  const [brief, setBrief] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<
    {
      day: Day;
      approval_id?: string;
      visits: {
        provider_place_id: string;
        name: string;
        start: string;
        minutes: number;
      }[];
      saved: boolean;
    }[]
  >([]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, plans, busy]);
  async function continuePlanning() {
    if (!api || busy || (!pending && !created)) return;
    setBusy(true);
    try {
      let target = created;
      if (!target && pending) {
        target = await api<Trip>(
          "/api/v1/trips",
          json("POST", {
            request_id: pending.requestId,
            name: pending.destination + " trip",
            destination: pending.destination,
            start_date: pending.start_date,
            end_date: pending.end_date,
            timezone: pending.timezone,
            description: "",
          }),
        );
        setCreated(target);
        setPending(null);
        refresh?.();
      }
      if (!target) return;
      const days = await api<Day[]>(`/api/v1/trips/${target.id}/days`);
      for (const day of days.slice(0, 2)) {
        if (plans.some((p) => p.day.id === day.id)) continue;
        const result = await api<{
          approval_id?: string;
          visits: {
            provider_place_id: string;
            name: string;
            start: string;
            minutes: number;
          }[];
        }>(
          `/api/v1/trips/${target.id}/days/${day.id}/assistant`,
          json("POST", {
            message:
              `Plan a day on ${day.date} in ${target.destination}. Traveler request: ${brief}`.slice(
                0,
                500,
              ),
            ids: day.activities.map((a) => a.id),
            names: day.activities.map((_, i) => `Stop ${i + 1}`),
            previous: "",
          }),
        );
        if (!result.visits?.length)
          throw new Error("I couldn’t build that day yet. Try again.");
        setPlans((prev) => [
          ...prev,
          {
            day,
            approval_id: result.approval_id,
            visits: result.visits,
            saved: false,
          },
        ]);
      }
      setPlanningInterrupted(false);
    } catch (e) {
      setPlanningInterrupted(true);
      setHistory((h) => [...h, "Continue planning", (e as Error).message]);
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    const message = draft.trim();
    if (!message || busy) return;
    setDraft("");
    if (
      (pending || created) &&
      /^(?:yes|ok(?:ay)?|sure|(?:can you )?continue|go ahead|create it|(?:ok(?:ay)?[, ]+)?(?:please )?plan it(?: for me)?)[.!? ]*$/i.test(
        message,
      )
    ) {
      await continuePlanning();
      return;
    }
    const conversation = [...history, message];
    setBusy(true);
    try {
      let response = waypointHelp(message);
      if (!response && api && trips !== undefined) {
        const d = new Date();
        const today = [
          d.getFullYear(),
          String(d.getMonth() + 1).padStart(2, "0"),
          String(d.getDate()).padStart(2, "0"),
        ].join("-");
        const result = await api<DraftTrip>(
          "/api/v1/trip-chat",
          json("POST", { today, messages: conversation.slice(-9) }),
        );
        if (result.action === "create") {
          setBrief(
            conversation
              .filter((_, i) => i % 2 === 0)
              .slice(-3)
              .join(". "),
          );
          setCreated(null);
          setPlans([]);
          setPlanningInterrupted(false);
          setPending({ ...result, requestId: crypto.randomUUID() });
          response = `Proposed trip to ${result.destination} for ${result.start_date} through ${result.end_date} (${result.timezone}). Shall I create it and suggest stops for the first two days? You can also change the dates.`;
        } else {
          setPending(null);
          response = result.reply;
        }
      }
      setHistory([
        ...conversation,
        response || "Open My trips and sign in to plan a new trip with me.",
      ]);
    } catch (e) {
      setHistory([...conversation, (e as Error).message]);
      setDraft(message);
    } finally {
      setBusy(false);
    }
  }
  const launcher = useRef<HTMLButtonElement>(null);
  const messageInput = useRef<HTMLInputElement>(null);
  const active = trip || chosen;
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (open) messageInput.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      launcher.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }
  }, [open]);
  function dismiss() {
    restoreFocus.current = true;
    setOpen(false);
    setChosen(null);
  }
  if (open && active)
    return (
      <ConnectedAssistant
        key={active.id}
        trip={active}
        refresh={refresh}
        close={dismiss}
      />
    );
  return (
    <>
      <button
        ref={launcher}
        className="assistant-launcher"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          Ask<span className="assistant-name"> Waypoint</span>
        </span>
      </button>
      {open && (
        <section
          id="trip-assistant"
          aria-label="Waypoint help"
          onKeyDown={(e) => {
            if (e.key === "Escape") dismiss();
          }}
        >
          <ChatHeader close={dismiss} />
          <div
            className="assistant-log"
            role="log"
            ref={log}
            aria-live="polite"
          >
            {!history.length && (
              <div className="chat-start">
                <h3>Where to next?</h3>
                <p>
                  {trips
                    ? "Describe a new trip or choose one below."
                    : "Ask how to plan a trip with Waypoint."}
                </p>
              </div>
            )}
            {history.map((line, i) => (
              <p key={i} data-role={i % 2 === 0 ? "You" : "Waypoint"}>
                {line}
              </p>
            ))}
            {(pending || (created && planningInterrupted)) && (
              <button disabled={busy} onClick={continuePlanning}>
                {pending ? "Create trip and plan" : "Continue planning"}
              </button>
            )}
            {created && (
              <p>
                <Link
                  className="text-link"
                  href={`/trips/${created.id}/itinerary`}
                >
                  Open {created.name} →
                </Link>
              </p>
            )}
            {plans.map((p) => (
              <div key={p.day.id}>
                <strong>{p.day.date}</strong>
                <ol>
                  {p.visits.map((v) => (
                    <li key={v.provider_place_id}>
                      {v.start} · {v.name} · {v.minutes} min
                    </li>
                  ))}
                </ol>
                <button
                  disabled={busy || p.saved}
                  onClick={async () => {
                    if (!api) return;
                    setBusy(true);
                    try {
                      await api(
                        `/api/v1/days/${p.day.id}/assistant-plan`,
                        json(
                          "POST",
                          p.approval_id
                            ? {
                                approval_id: p.approval_id,
                                idempotency_key: p.approval_id,
                              }
                            : { visits: p.visits },
                        ),
                      );
                      setPlans((prev) =>
                        prev.map((item) =>
                          item.day.id === p.day.id
                            ? { ...item, saved: true }
                            : item,
                        ),
                      );
                    } catch (e) {
                      setHistory((h) => [
                        ...h,
                        "Save day",
                        (e as Error).message,
                      ]);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {p.saved ? "Day saved" : "Save day to itinerary"}
                </button>
              </div>
            ))}
            {busy && <p role="status">Working on your request…</p>}
            {!pending &&
              !created &&
              trips?.map((t) => (
                <button
                  key={t.id}
                  className="secondary small"
                  onClick={() => setChosen(t)}
                >
                  {t.name}
                </button>
              ))}
            {trips === undefined && (
              <Link className="text-link" href="/trips">
                Open My trips →
              </Link>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              ref={messageInput}
              aria-label="Message Waypoint"
              value={draft}
              maxLength={500}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about Waypoint…"
            />
            <ChatSend disabled={busy || !draft.trim()} />
          </form>
        </section>
      )}
    </>
  );
}

function ConnectedAssistant({
  trip,
  refresh,
  close,
}: {
  trip: Trip;
  refresh?: () => void;
  close: () => void;
}) {
  const days = useResource<Day[]>(`/api/v1/trips/${trip.id}/days`);
  const places = useResource<SavedPlace[]>(`/api/v1/trips/${trip.id}/places`);
  const [selected, setSelected] = useState("");
  const day = days.data?.find((d) => d.id === selected) || days.data?.[0];
  if (!day || !places.data)
    return (
      <section id="trip-assistant" aria-label="Trip assistant">
        <header>
          <strong>{trip.name}</strong>
          <button onClick={close}>Close</button>
        </header>
        <p role="status">
          {days.error ||
            places.error ||
            (days.loading || places.loading
              ? "Loading your trip…"
              : "No itinerary days available.")}
        </p>
        {(days.error || places.error) && (
          <button
            onClick={() => {
              days.reload();
              places.reload();
            }}
          >
            Retry
          </button>
        )}
      </section>
    );
  function reload() {
    days.reload();
    places.reload();
    refresh?.();
  }
  return (
    <TripAssistant
      key={day.id}
      tripId={trip.id}
      day={day}
      places={places.data}
      reload={reload}
      onPlanSaved={(id) => {
        setSelected(id);
        reload();
      }}
      tripName={trip.name}
      onDismiss={close}
    />
  );
}
