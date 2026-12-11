"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { cities, planKey, tripLength } from "@/lib/landing-plan";
import "../landing.css";

export default function Home() {
  const router = useRouter();
  const [destination, setDestination] = useState("");
  const [directory, setDirectory] = useState<Record<string, string>>(cities);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState(false);
  async function loadCities(value: string) {
    setQuery(value);
    if (loaded) return;
    setLoaded(true);
    try {
      const res = await fetch("/travel/cities.json");
      if (!res.ok) throw new Error();
      const rows: [string, string, string][] = await res.json();
      const countries = new Intl.DisplayNames(["en"], { type: "region" });
      setDirectory({
        ...cities,
        ...Object.fromEntries(
          rows.map(([city, country, tz]) => [
            city + ", " + countries.of(country),
            tz,
          ]),
        ),
      });
    } catch {
      setLoaded(false);
    }
  }
  const [origin, setOrigin] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [length, setLength] = useState(3);
  const [travelers, setTravelers] = useState(1);
  const [companion, setCompanion] = useState("Solo");
  const [zone, setZone] = useState("");
  const [error, setError] = useState("");
  function changeLength(date: string, n: number) {
    setLength(n);
    if (date && n >= 1 && n <= 366) {
      const t = new Date(date + "T12:00:00Z");
      t.setUTCDate(t.getUTCDate() + n - 1);
      setEnd(t.toISOString().slice(0, 10));
    }
  }
  const [step, setStep] = useState(0);
  const questions = [
    "Where are you traveling to?",
    "Where are you traveling from?",
    "When are you traveling?",
    "How long is your trip?",
    "How many people are traveling?",
    "Who are you traveling with?",
  ];
  const prompt = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    prompt.current?.focus({ preventScroll: true });
    prompt.current?.scrollIntoView({ block: "nearest" });
  }, [step]);
  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (step < 5) {
      if (step === 0 && !directory[destination]) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: zone }).format();
        } catch {
          setError("Choose a destination time zone.");
          return;
        }
      }
      setStep(step + 1);
      return;
    }
    const duration = tripLength(start, end);
    if (
      !destination.trim() ||
      !origin.trim() ||
      !Number.isFinite(duration) ||
      duration < 1 ||
      duration > 366
    ) {
      setError("Enter both cities and a date range of 1–366 days.");
      return;
    }
    const timezone = directory[destination] || zone.trim();
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone }).format();
    } catch {
      setError("Choose a valid destination time zone.");
      return;
    }
    try {
      sessionStorage.setItem(
        planKey,
        JSON.stringify({
          brief: {
            destination: destination.trim(),
            origin: origin.trim(),
            start,
            end,
            travelers,
            companion,
            timezone,
          },
        }),
      );
      router.push("/trips/plan");
    } catch {
      setError(
        "Enable browser storage to carry your plan into your workspace.",
      );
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
      <section className="chat-sheet">
        <form key={step} onSubmit={submit}>
          <div className="question-progress" aria-hidden="true">
            {questions.map((q, i) => (
              <span key={q} data-filled={i <= step} />
            ))}
          </div>
          <p className="journal-label">Question {step + 1} of 6</p>
          <h1 ref={prompt} tabIndex={-1}>
            {questions[step]}
          </h1>
          {step < 2 && (
            <>
              <input
                aria-label={questions[step]}
                required
                maxLength={100}
                list="choices"
                placeholder="Enter a city"
                value={step === 0 ? destination : origin}
                onFocus={() =>
                  void loadCities(step === 0 ? destination : origin)
                }
                onChange={(e) => {
                  (step === 0 ? setDestination : setOrigin)(e.target.value);
                  setQuery(e.target.value);
                }}
              />
              <datalist id="choices">
                {Object.keys(directory)
                  .filter((c) => c.toLowerCase().includes(query.toLowerCase()))
                  .slice(0, 24)
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </datalist>
            </>
          )}
          {step === 0 && destination && !directory[destination] && (
            <label>
              Destination time zone
              <input
                required
                list="zones"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              />
              <datalist id="zones">
                {Intl.supportedValuesOf("timeZone").map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </datalist>
            </label>
          )}
          {step === 2 && (
            <div className="land-pair">
              <label>
                Arrival
                <input
                  required
                  type="date"
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    if (!end || end < e.target.value)
                      changeLength(e.target.value, length);
                    else setLength(tripLength(e.target.value, end));
                  }}
                />
              </label>
              <label>
                Last day
                <input
                  required
                  type="date"
                  min={start}
                  value={end}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setLength(tripLength(start, e.target.value) || 1);
                  }}
                />
              </label>
            </div>
          )}
          {step === 3 && (
            <label>
              Days, calculated from your dates
              <input
                type="number"
                min="1"
                max="366"
                required
                value={length || ""}
                onChange={(e) => changeLength(start, +e.target.value)}
              />
            </label>
          )}
          {step === 4 && (
            <label>
              Travelers
              <input
                type="number"
                required
                min="1"
                max="100"
                value={travelers || ""}
                onChange={(e) => {
                  setTravelers(+e.target.value);
                  setCompanion(
                    +e.target.value === 1
                      ? "Solo"
                      : +e.target.value === 2
                        ? "Partner"
                        : "Friends",
                  );
                }}
              />
            </label>
          )}
          {step === 5 && (
            <div className="land-options">
              {["Solo", "Partner", "Friends", "Family"]
                .filter((c) =>
                  travelers === 1
                    ? c === "Solo"
                    : c !== "Solo" && (c !== "Partner" || travelers === 2),
                )
                .map((c) => (
                  <label key={c}>
                    <input
                      type="radio"
                      name="companion"
                      checked={companion === c}
                      onChange={() => setCompanion(c)}
                    />
                    {c}
                  </label>
                ))}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="question-actions">
            {step > 0 ? (
              <button
                type="button"
                className="question-back"
                onClick={() => {
                  setError("");
                  setStep(step - 1);
                }}
              >
                ← Back
              </button>
            ) : (
              <Link href="/" className="question-back">
                ← Home
              </Link>
            )}
            <button className="land-cta">
              {step === 5 ? "Plan My Trip" : "Continue"} →
            </button>
          </div>
        </form>
        {step < 2 && (
          <small>
            City data by <a href="https://www.geonames.org/">GeoNames</a> ·{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
          </small>
        )}
      </section>
    </main>
  );
}
