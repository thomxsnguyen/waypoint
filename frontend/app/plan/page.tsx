"use client";
import { useDepartureCity } from "@/components/departure-location";
import { Brand } from "@/components/brand";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  featuredNames,
  knownDestination,
  loadDestinations,
  suggestDestination,
} from "@/lib/destination-spelling";
import { json, request } from "@/lib/api";
import { planKey, type PlanBrief } from "@/lib/landing-plan";
import "../landing.css";

type Brief = PlanBrief & { days: number };
type Turn = { speaker: "Waypoint" | "You"; text: string };
const openingQuestion = "Where would you like to go?";
const openingHint = "A city, a country, or even a rough idea is enough.";
const greeting = `${openingQuestion} ${openingHint}`;
const reviewQuestion =
  "Ready to build your itinerary, or would you like to change anything?";

function PlannerQuestion({ text }: { text: string }) {
  if (text === openingQuestion) {
    return (
      <>
        <h2>Which city or region did you mean?</h2>
        <p>Try adding a state or country, or name a nearby city.</p>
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
  const departure = useDepartureCity();
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([
    { speaker: "Waypoint", text: greeting },
  ]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [question, setQuestion] = useState(greeting);
  const [draft, setDraft] = useState("");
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

  function send(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    if (correction) {
      suggestionButton.current?.focus();
      return;
    }
    if (question.startsWith(openingQuestion)) {
      const match = suggestDestination(message, names);
      if (match) {
        setError("");
        setCorrection(match);
        return;
      }
      void answer(message, knownDestination(message, names));
      return;
    }
    void answer(message);
  }

  async function answer(message: string, confirmedDestination?: string) {
    if (busy) return;
    setCorrection(undefined);
    editor.current?.focus({ preventScroll: true });
    setBusy(true);
    setError("");
    setDraft("");
    setTurns((t) => [...t, { speaker: "You", text: message }]);
    try {
      const d = new Date();
      const today = [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
      // Preserve an explicit choice even if the model tries to "fix" a
      // spelling the traveler chose to keep.
      const current = confirmedDestination
        ? { ...brief, destination: confirmedDestination }
        : brief;
      const result = await request<{
        brief: Brief;
        question: string;
        ready: boolean;
      }>(
        null,
        "/api/v1/planner-chat",
        json("POST", {
          brief:
            current?.origin || !departure
              ? current
              : { ...current, origin: departure },
          question,
          message,
          today,
        }),
      );
      setBrief(result.brief);
      setQuestion(result.question);
      setReady(result.ready);
      const b = result.brief;
      if (result.question === openingQuestion) {
        setDraft(message);
      }
      setTurns((t) => [
        ...t,
        {
          speaker: "Waypoint",
          text: result.ready
            ? `Your trip from ${b.origin} to ${b.destination} is set for ${b.start} through ${b.end} (${b.days} days). Travelers: ${b.travelers} · ${b.companion}. ${reviewQuestion}`
            : result.question,
        },
      ]);
    } catch (e) {
      setError((e as Error).message);
      setDraft(message);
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
  function plan() {
    try {
      sessionStorage.setItem(planKey, JSON.stringify({ brief, preferences }));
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
                              onClick={() => void answer(corrected, suggestion)}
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
                    <PlannerQuestion text={turns[turns.length - 1].text} />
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
            {ready && (
              <>
                <details>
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
                <button disabled={busy} className="land-cta" onClick={plan}>
                  Plan My Trip ↗
                </button>
              </>
            )}
            {departure && !brief?.origin && (
              <p className="departure-hint">
                Suggested departure: <strong>{departure}</strong>. You can type
                a different city.
              </p>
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
                    : "Your reply…"
                }
                value={draft}
                onChange={(e) => {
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
          </>
        )}
      </section>
    </main>
  );
}
