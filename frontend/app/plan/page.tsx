"use client";
import { Brand } from "@/components/brand";
import { currentCity, type LocationResult } from "@/lib/current-location";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  featuredNames,
  destinationInRequest,
  destinationZone,
  knownDestination,
  loadDestinations,
  suggestDestination,
} from "@/lib/destination-spelling";
import { json, request } from "@/lib/api";
import { PlannerChoices, plannedUSD, wantsIdeas } from "./choices";
import { draftReply, travelPreferences } from "./preferences";
import { planKey, type PlanBrief } from "@/lib/landing-plan";
import "../landing.css";

type Brief = PlanBrief & { days: number };
type Turn = { speaker: "Waypoint" | "You"; text: string; note?: string };
const openingQuestion = "Where would you like to go?";
const openingHint = "A city, a country, or even a rough idea is enough.";
const greeting = `${openingQuestion} ${openingHint}`;
const reviewQuestion =
  "Ready to build your itinerary, or would you like to change anything?";

function summary(brief: Brief) {
  const where = brief.origin
    ? `${brief.origin} to ${brief.destination}`
    : brief.destination;
  return `${where} · ${brief.start} through ${brief.end} (${brief.days} ${brief.days === 1 ? "day" : "days"}). Travelers: ${brief.travelers}${brief.companion ? " · " + brief.companion : ""}.`;
}

function PlannerQuestion({
  text,
  previous,
}: {
  text: string;
  previous?: string;
}) {
  if (text === openingQuestion) {
    if (previous && wantsIdeas(previous))
      return <h2>Which trip sounds like you?</h2>;
    return (
      <>
        <h2>Which city or region did you mean?</h2>
        <p>Here are a few ideas to get you started.</p>
      </>
    );
  }
  if (text.startsWith(openingQuestion)) {
    return (
      <>
        <h2>{openingQuestion}</h2>
        <p>{text.slice(openingQuestion.length).trim() || openingHint}</p>
      </>
    );
  }
  if (text.endsWith(reviewQuestion)) {
    return (
      <>
        <h2>{reviewQuestion}</h2>
        <p>{text.slice(0, -reviewQuestion.length).trim()}</p>
      </>
    );
  }
  return <h2>{text}</h2>;
}
export default function Planner() {
  const [intro, setIntro] = useState(true);
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([
    { speaker: "Waypoint", text: greeting },
  ]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [question, setQuestion] = useState(greeting);
  const [draft, setDraft] = useState("");
  const [location, setLocation] = useState<
    LocationResult | { status: "finding" }
  >();
  const lookup = useRef(0);
  const askingDestination = question.startsWith(openingQuestion);
  const askingOrigin = question.startsWith("Where will you be traveling from");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [names, setNames] = useState(featuredNames);
  const [correction, setCorrection] =
    useState<ReturnType<typeof suggestDestination>>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const suggestionButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void loadDestinations().then(setNames);
  }, []);

  function clearLocation() {
    // A pending browser request can finish after the traveler types or sends.
    ++lookup.current;
    setLocation(undefined);
  }

  async function locate() {
    const requestId = ++lookup.current;
    setLocation({ status: "finding" });
    const result = await currentCity();
    if (requestId !== lookup.current) return;
    setLocation(result);
  }

  function send(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    if (correction) {
      suggestionButton.current?.focus();
      return;
    }
    if (askingDestination) {
      const match = suggestDestination(message, names);
      if (match) {
        clearLocation();
        setError("");
        setCorrection(match);
        return;
      }
      void answer(message, destinationInRequest(message, names));
      return;
    }
    void answer(message);
  }

  async function answer(
    message: string,
    confirmedDestination?: string,
    action?: "skip" | "defaults",
  ) {
    if (busy) return;
    clearLocation();
    setCorrection(undefined);
    editor.current?.focus({ preventScroll: true });
    setBusy(true);
    setError("");
    setDraft("");
    setTurns((t) => [...t, { speaker: "You", text: action || message }]);
    try {
      const nextPreferences = travelPreferences(preferences, message);
      if (nextPreferences.length > 600) {
        throw new Error(
          "Your preferences are full. Shorten them to 600 characters so I can keep this change.",
        );
      }
      const note =
        !confirmedDestination &&
        draftReply(message, preferences, brief?.travelers);
      if (note) {
        setPreferences(nextPreferences);
        setTurns((t) => [...t, { speaker: "Waypoint", text: question, note }]);
        return;
      }
      const d = new Date();
      const today = [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
      // Preserve an explicit choice even if the model tries to "fix" a
      // spelling the traveler chose to keep.
      const timezone = confirmedDestination
        ? await destinationZone(confirmedDestination)
        : undefined;
      const origin =
        askingOrigin &&
        !action &&
        (location?.status === "found" && message === location.city
          ? message
          : knownDestination(message, names));
      const current = confirmedDestination
        ? { ...brief, destination: confirmedDestination, timezone }
        : origin
          ? { ...brief, origin }
          : brief;
      const result = await request<{
        brief: Brief;
        question: string;
        ready: boolean;
      }>(
        null,
        "/api/v1/planner-chat",
        json("POST", {
          action,
          brief: current,
          question,
          message,
          today,
        }),
      );
      setBrief(result.brief);
      setQuestion(result.question);
      setReady(result.ready);
      const b = result.brief;
      if (message) setPreferences(nextPreferences);
      if (result.question === openingQuestion && !wantsIdeas(message)) {
        setDraft(message);
      }
      setTurns((t) => [
        ...t,
        {
          speaker: "Waypoint",
          text: result.ready
            ? `${summary(b)} ${reviewQuestion}`
            : result.question,
        },
      ]);
    } catch (e) {
      setError((e as Error).message);
      setDraft(action ? draft : message);
      setTurns((t) => t.slice(0, -1));
    } finally {
      setBusy(false);
    }
  }
  const [preferences, setPreferences] = useState("");
  const [restored, setRestored] = useState(false);
  const conversationKey = "waypoint.planner-conversation.v1";
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(conversationKey);
      if (raw) {
        const saved = JSON.parse(raw);
        if (
          Array.isArray(saved.turns) &&
          saved.turns.length &&
          saved.turns.every(
            (turn: Turn) =>
              turn &&
              typeof turn.text === "string" &&
              ["Waypoint", "You"].includes(turn.speaker),
          )
        ) {
          // Restore the tab-local draft once after hydration, before writing to storage.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setTurns(saved.turns);
          if (saved.turns.length > 1 || saved.draft) setIntro(false);
          setBrief(saved.brief);
          setReady(Boolean(saved.ready && saved.brief));
          setQuestion(saved.question ?? greeting);
          setDraft(saved.draft || "");
          setPreferences(saved.preferences || "");
        }
      }
    } catch {
      /* Storage may be unavailable in private browsing. */
    }
    setRestored(true);
    const timer = window.setTimeout(() => setIntro(false), 1900);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!restored || busy) return;
    try {
      sessionStorage.setItem(
        conversationKey,
        JSON.stringify({ turns, brief, ready, question, draft, preferences }),
      );
    } catch {
      /* The conversation remains usable in memory. */
    }
  }, [restored, busy, turns, brief, ready, question, draft, preferences]);
  const budgetCents = plannedUSD(preferences);
  function startOver() {
    if (!window.confirm("Clear the trip draft and preferences in this tab?"))
      return;
    clearLocation();
    setCorrection(undefined);
    setTurns([{ speaker: "Waypoint", text: greeting }]);
    setBrief(null);
    setQuestion(greeting);
    setReady(false);
    setPreferences("");
    setDraft("");
    setError("");
    editor.current?.focus();
  }
  function plan(bookingsFirst: boolean) {
    try {
      sessionStorage.setItem(
        planKey,
        JSON.stringify({ brief, preferences, budgetCents, bookingsFirst }),
      );
      sessionStorage.removeItem(conversationKey);
      router.push("/trips/plan");
    } catch {
      setError("Enable browser storage to continue to your itinerary.");
    }
  }
  return (
    <main className="wp-landing chat-page">
      <nav className="land-nav">
        <Brand />
        <Link href="/trips">My trips ↗</Link>
      </nav>
      <section className="travel-chat">
        <header>
          <h1 className={intro ? "planner-intro" : "planner-title-hidden"}>
            Tell me about
            <br />
            <em>your trip.</em>
          </h1>
        </header>
        {!intro && (
          <>
            <div
              className="travel-thread"
              aria-live="polite"
              aria-atomic="true"
            >
              {!busy && (
                <div
                  key={correction ? "suggestion" : turns.length}
                  className="travel-message"
                >
                  {!correction && turns.at(-1)?.note && (
                    <p>{turns.at(-1)?.note}</p>
                  )}
                  {correction ? (
                    <>
                      {correction.choices.length === 1 ? (
                        <h2>
                          Did you mean{" "}
                          <span className="suggested-place">
                            {correction.choices[0].suggestion}
                          </span>
                          ?
                        </h2>
                      ) : (
                        <h2>Which place did you mean?</h2>
                      )}
                      <div className="spelling-options">
                        {correction.choices.map(
                          ({ suggestion, corrected }, i) => (
                            <button
                              key={suggestion}
                              ref={i === 0 ? suggestionButton : undefined}
                              autoFocus={i === 0}
                              onClick={() =>
                                void answer(
                                  corrected,
                                  destinationInRequest(corrected, names) ??
                                    suggestion,
                                )
                              }
                            >
                              {correction.choices.length === 1 ? "Use " : ""}
                              {suggestion}
                            </button>
                          ),
                        )}
                        <button
                          onClick={() =>
                            void answer(draft.trim(), correction.original)
                          }
                        >
                          Keep “{correction.original}”
                        </button>
                      </div>
                    </>
                  ) : (
                    <PlannerQuestion
                      previous={turns.at(-2)?.text}
                      text={
                        ready && brief
                          ? `${summary(brief)} ${reviewQuestion}`
                          : turns[turns.length - 1].text
                      }
                    />
                  )}
                </div>
              )}
              {busy && (
                <p className="travel-thinking" role="status">
                  Preparing your next question
                  <span aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </p>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {ready && brief && !busy && (
              <>
                {brief.suggested_start && (
                  <label className="suggested-date">
                    Suggested start
                    <input
                      type="date"
                      value={brief.start}
                      onChange={(event) => {
                        const start = event.target.value;
                        if (!start || start.length !== 10) return;
                        const end = new Date(start + "T00:00:00Z");
                        end.setUTCDate(end.getUTCDate() + brief.days - 1);
                        setBrief({
                          ...brief,
                          start,
                          end: end.toISOString().slice(0, 10),
                        });
                      }}
                    />
                  </label>
                )}
                {budgetCents && (
                  <p className="budget-summary">
                    Trip budget ·{" "}
                    {(budgetCents / 100).toLocaleString("en-US", {
                      style: "currency",
                      currency: "USD",
                      minimumFractionDigits: 0,
                    })}{" "}
                    USD in Organizer
                  </p>
                )}
                <details className="review-options">
                  <summary>Travel preferences (optional)</summary>
                  <label>
                    Budget, interests, pace, transportation, must-see stops or
                    reservations
                    <textarea
                      maxLength={600}
                      rows={3}
                      value={preferences}
                      onChange={(e) => setPreferences(e.target.value)}
                    />
                  </label>
                </details>
                <div className="plan-actions">
                  <button className="land-cta" onClick={() => plan(false)}>
                    Plan My Trip ↗
                  </button>
                  <button className="planner-link" onClick={() => plan(true)}>
                    Add bookings first
                  </button>
                </div>
              </>
            )}
            {!busy &&
              !correction &&
              !ready &&
              (askingDestination || brief?.destination) && (
                <PlannerChoices
                  question={question}
                  answer={answer}
                  destinationPrompt={askingDestination}
                  previous={turns.at(-2)?.text ?? ""}
                />
              )}
            {!busy && !ready && !correction && askingOrigin && (
              <div className="location-choice">
                <button
                  type="button"
                  disabled={location?.status === "finding"}
                  onClick={
                    location?.status === "found"
                      ? () => void answer(location.city)
                      : locate
                  }
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  >
                    <circle cx="12" cy="12" r="8" />
                    <circle
                      cx="12"
                      cy="12"
                      r="3"
                      fill="currentColor"
                      stroke="none"
                    />
                    <path d="M12 1v3m0 16v3M1 12h3m16 0h3" />
                  </svg>
                  {location?.status === "finding"
                    ? "Finding your city…"
                    : location?.status === "error"
                      ? "Try again"
                      : location?.status === "found"
                        ? `Leave from ${location.city}`
                        : "Use my current location"}
                </button>
                <p role="status">
                  {location?.status === "error"
                    ? location.message
                    : location?.status === "found"
                      ? `Are you leaving from ${location.city}? Confirm above or type another city.`
                      : "We’ll suggest a departure city for you to confirm."}
                </p>
              </div>
            )}
            <form onSubmit={send} className="travel-composer">
              <textarea
                ref={editor}
                readOnly={busy}
                rows={2}
                maxLength={750}
                aria-label="Message Waypoint"
                placeholder={
                  turns.length === 1
                    ? "Kyoto for a week with my partner…"
                    : ready
                      ? "Anything you’d like to change?"
                      : askingOrigin
                        ? "Enter your departure city"
                        : "Your reply…"
                }
                value={draft}
                onChange={(e) => {
                  clearLocation();
                  setCorrection(undefined);
                  setDraft(e.target.value);
                }}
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
              />
              {!correction && (
                <button
                  disabled={busy || !draft.trim()}
                  aria-label="Send message"
                >
                  Send ↑
                </button>
              )}
            </form>
            {!busy && turns.length > 1 && (
              <button
                type="button"
                className="planner-link"
                onClick={startOver}
              >
                Start over
              </button>
            )}
          </>
        )}
      </section>
    </main>
  );
}
