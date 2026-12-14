"use client";
import { useDepartureCity } from "@/components/departure-location";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { json, request } from "@/lib/api";
import { planKey, type PlanBrief } from "@/lib/landing-plan";
import "../landing.css";

type Brief = PlanBrief & { days: number };
type Turn = { speaker: "Waypoint" | "You"; text: string };
const openingQuestion = "Where would you like to go?";
const openingHint = "A city, a country, or even a rough idea is enough.";
const greeting = `${openingQuestion} ${openingHint}`;
const reviewQuestion = "Ready to build your itinerary, or would you like to change anything?";

function PlannerQuestion({ text }: { text: string }) {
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
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turns.length > 1) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [turns, busy]);
  async function send(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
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
      const result = await request<{
        brief: Brief;
        question: string;
        ready: boolean;
      }>(
        null,
        "/api/v1/planner-chat",
        json("POST", {
          brief:
            brief?.origin || !departure
              ? brief
              : { ...brief, origin: departure },
          question,
          message,
          today,
        }),
      );
      setBrief(result.brief);
      setQuestion(result.question);
      setReady(result.ready);
      const b = result.brief;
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
          setQuestion(saved.question || greeting);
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
        <Link className="land-logo" href="/">
          waypoint<span>.</span>
        </Link>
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
              role="log"
              aria-label="Planner conversation"
            >
              {turns.map((turn, i) => (
                <div
                  key={i}
                  className="travel-message"
                  data-speaker={turn.speaker}
                >
                  {turn.speaker === "Waypoint" && i === turns.length - 1 ? (
                    <PlannerQuestion text={turn.text} />
                  ) : (
                    <>
                      <small>{turn.speaker}</small>
                      <p>{turn.text}</p>
                    </>
                  )}
                </div>
              ))}
              {busy && (
                <p className="travel-thinking" role="status">
                  Waypoint is thinking
                  <span aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </p>
              )}
              <div ref={bottom} />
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
              />
              <button
                disabled={busy || !draft.trim()}
                aria-label="Send message"
              >
                Send ↑
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
