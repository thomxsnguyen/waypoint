"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { cities, planKey, tripLength } from "@/lib/landing-plan";
import "./landing.css";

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
  function submit(e: FormEvent) {
    e.preventDefault();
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
    <main className="wp-landing" id="top">
      <nav className="land-nav" aria-label="Main navigation">
        <Link className="land-logo" href="/">
          waypoint<span>.</span>
        </Link>
        <div>
          <a href="#planner">Trip planner</a>
          <Link href="/trips">My trips ↗</Link>
        </div>
      </nav>
      <section className="land-hero" aria-labelledby="land-title">
        <div className="land-hero-copy">
          <h1 id="land-title">
            Somewhere
            <br />
            <em>new.</em>
          </h1>
          <p>
            From your first idea to a day-by-day itinerary, plan a trip that
            feels like yours.
          </p>
          <a className="land-cta" href="#planner">
            Start planning <span aria-hidden="true">↘</span>
          </a>
        </div>
        <figure>
          <div
            className="land-photo"
            role="img"
            aria-label="Travelers walking past wooden townhouses toward Yasaka Pagoda at sunset"
          />
          <figcaption>
            <span>Higashiyama, Kyoto</span>
            <span>Japan</span>
          </figcaption>
        </figure>
      </section>
      <section id="planner" className="land-planner">
        <div className="land-intro">
          <h2>
            Your trip,
            <br />
            <em>by design.</em>
          </h2>
          <p>
            Choose where, when, and who’s coming. Waypoint will build an
            itinerary around your answers.
          </p>
        </div>
        <form onSubmit={submit}>
          <datalist id="travel-cities">
            {Object.keys(directory)
              .filter((c) =>
                c.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
              )
              .slice(0, 24)
              .map((c) => (
                <option key={c} value={c} />
              ))}
          </datalist>
          <div className="land-pair">
            <label>
              Where are you traveling to?
              <input
                required
                maxLength={100}
                list="travel-cities"
                value={destination}
                onFocus={() => void loadCities(destination)}
                onChange={(e) => {
                  setDestination(e.target.value);
                  setZone("");
                  setQuery(e.target.value);
                }}
                placeholder="Search or enter a destination"
              />
            </label>
            <label>
              Where are you traveling from?
              <input
                required
                maxLength={100}
                list="travel-cities"
                value={origin}
                onFocus={() => void loadCities(origin)}
                onChange={(e) => {
                  setOrigin(e.target.value);
                  setQuery(e.target.value);
                }}
                placeholder="Departure city"
              />
            </label>
          </div>
          {destination && !directory[destination] && (
            <label>
              Destination time zone
              <input
                required
                list="travel-zones"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                placeholder="e.g. Europe/Paris"
              />
              <datalist id="travel-zones">
                {Intl.supportedValuesOf("timeZone").map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </datalist>
            </label>
          )}
          <fieldset>
            <legend>When are you traveling?</legend>
            <div className="land-pair">
              <label>
                Arrival
                <input
                  type="date"
                  required
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    if (!end || e.target.value > end)
                      changeLength(e.target.value, length);
                    else setLength(tripLength(e.target.value, end) || 1);
                  }}
                />
              </label>
              <label>
                Last day
                <input
                  type="date"
                  required
                  min={start}
                  value={end}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    if (start)
                      setLength(tripLength(start, e.target.value) || 1);
                  }}
                />
              </label>
            </div>
          </fieldset>
          <div className="land-pair">
            <label>
              How long is your trip?
              <span className="land-unit">
                <input
                  aria-label="Trip duration in days"
                  type="number"
                  min="1"
                  max="366"
                  required
                  value={length || ""}
                  onChange={(e) => changeLength(start, Number(e.target.value))}
                />
                <span>days</span>
              </span>
            </label>
            <label>
              How many people are traveling?
              <input
                type="number"
                min="1"
                max="100"
                required
                value={travelers || ""}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setTravelers(n);
                  if (n === 1) setCompanion("Solo");
                  else if (n > 1 && companion === "Solo")
                    setCompanion(n === 2 ? "Partner" : "Friends");
                }}
              />
            </label>
          </div>
          <fieldset>
            <legend>Who are you traveling with?</legend>
            <div className="land-options">
              {["Solo", "Partner", "Friends", "Family"].map((c) => (
                <label key={c}>
                  <input
                    type="radio"
                    name="companion"
                    checked={c === companion}
                    onChange={() => {
                      setCompanion(c);
                      setTravelers(
                        c === "Solo"
                          ? 1
                          : c === "Partner"
                            ? 2
                            : Math.max(2, travelers),
                      );
                    }}
                  />
                  {c}
                </label>
              ))}
            </div>
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <button className="land-cta" type="submit">
            Plan My Trip <span aria-hidden="true">↗</span>
          </button>
        </form>
      </section>
      <footer className="land-footer">
        <a className="land-logo" href="#top">
          waypoint<span>.</span>
        </a>
        <div>
          <a href="https://www.geonames.org/">City data by GeoNames</a>
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            aria-label="City data license, Creative Commons Attribution 4.0"
          >
            CC BY 4.0
          </a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </div>
      </footer>
    </main>
  );
}
