"use client";
import Link from "next/link";
import { useState } from "react";
import "./landing.css";
const stops = [
  { name: "Kiyomizu-dera", lat: 34.9949, lon: 135.785, minutes: 60 },
  { name: "Yasaka Pagoda", lat: 34.9985, lon: 135.7792, minutes: 40 },
  { name: "Maruyama Park", lat: 35.0036, lon: 135.7807, minutes: 50 },
];
function distance(a: number, b: number) {
  return Math.hypot(
    (stops[a].lat - stops[b].lat) * 111,
    (stops[a].lon - stops[b].lon) * 91,
  );
}
export default function Home() {
  const [compact, setCompact] = useState(true),
    [active, setActive] = useState(0);
  const order = compact
    ? [0, ...[2, 1].sort((a, b) => distance(0, a) - distance(0, b))]
    : [0, 2, 1];
  const [delay, setDelay] = useState(false);
  let minute = delay ? 570 : 540,
    walk = 0;
  const timeline = order.map((id, i) => {
    const leg = i
      ? Math.ceil(((distance(order[i - 1], id) * 1.3) / 4) * 60)
      : 0;
    minute += leg;
    walk += leg;
    const start = minute;
    minute += stops[id].minutes;
    return {
      id,
      time:
        String(Math.floor(start / 60)).padStart(2, "0") +
        ":" +
        String(start % 60).padStart(2, "0"),
    };
  });
  const x = (id: number) => 40 + (stops[id].lon - 135.7792) * 42000,
    y = (id: number) => 45 + (35.0036 - stops[id].lat) * 19000;
  return (
    <main className="wp-landing journal">
      <nav className="land-nav">
        <Link className="land-logo" href="/">
          waypoint<span>.</span>
        </Link>
        <div>
          <a href="#fieldnotes">Sample itinerary</a>
          <Link href="/trips">My trips ↗</Link>
        </div>
      </nav>
      <section className="journal-hero">
        <div className="journal-copy">
          <p className="journal-label">Intelligent travel planning</p>
          <h1>
            Less planning.
            <br />
            <em>More exploring.</em>
          </h1>
          <p>
            Your personal AI travel planner. Build, organize, and optimize your entire trip in one place.
          </p>
          <Link className="land-cta" href="/plan">
            Start planning <span>↗</span>
          </Link>
        </div>
        <figure>
          <div
            className="land-photo"
            role="img"
            aria-label="A lantern-lit street leading to Yasaka Pagoda in Kyoto at dusk"
          />
          <figcaption>
            Higashiyama, Kyoto <span>35°00′ N &nbsp;135°47′ E</span>
          </figcaption>
        </figure>
      </section>
      <section id="fieldnotes" className="journal-preview">
        <p className="journal-label">Kyoto / Sample itinerary</p>
        <h2>A morning in Higashiyama.</h2>
        <p>
          Trace a walk through Kyoto’s eastern hills. Compare stop orders to see
          how a shorter walk changes your day.
        </p>
        <div className="journal-spread">
          <div>
            <div className="route-switch">
              {["Original order", "Shorter walk"].map((v, i) => (
                <button
                  key={v}
                  aria-pressed={compact === Boolean(i)}
                  onClick={() => setCompact(Boolean(i))}
                >
                  {v}
                </button>
              ))}
            </div>
            <label className="delay-demo"><input type="checkbox" checked={delay} onChange={(e) => setDelay(e.target.checked)} /> Leave 30 minutes later</label>
            {timeline.map(({ id, time }) => (
              <button
                key={id}
                className="journal-stop"
                aria-pressed={active === id}
                onClick={() => setActive(id)}
              >
                <time>{time}</time>
                <strong>{stops[id].name}</strong>
                <small>{stops[id].minutes} min</small>
              </button>
            ))}
            <p aria-live="polite">Estimated walking · {walk} minutes</p>
          </div>
          <figure className="route-figure">
            <svg
              viewBox="0 0 330 250"
              aria-label="Schematic walking route through Higashiyama"
            >
              <defs>
                <pattern
                  id="streets"
                  width="35"
                  height="26"
                  patternTransform="rotate(-14)"
                  patternUnits="userSpaceOnUse"
                >
                  <rect
                    width="35"
                    height="26"
                    fill="#e3e9df"
                    stroke="#fff"
                    strokeWidth="4"
                  />
                </pattern>
              </defs>
              <rect width="330" height="250" fill="url(#streets)" />
              <polyline
                points={order.map((id) => x(id) + "," + y(id)).join(" ")}
                fill="none"
                stroke="#215840"
                strokeWidth="4"
              />
              {order.map((id, i) => (
                <g
                  key={id}
                  tabIndex={0}
                  role="button"
                  aria-label={`Stop ${i+1}: ${stops[id].name}`} aria-pressed={active === id}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActive(id);
                    }
                  }}
                  onClick={() => setActive(id)}
                >
                  <circle
                    cx={x(id)}
                    cy={y(id)}
                    r={active === id ? 16 : 12}
                    fill={active === id ? "#232c27" : "#215840"}
                  />
                  <text
                    x={x(id)}
                    y={y(id) + 5}
                    textAnchor="middle"
                    fill="white"
                  >
                    {i + 1}
                  </text>
                </g>
              ))}
            </svg>
            <figcaption>
              {stops[active].name} <span>Illustrative route</span>
            </figcaption>
          </figure>
        </div>
      </section>
      <footer className="land-footer">
        <Link className="land-cta" href="/plan">
          Start planning ↗
        </Link>
        <div>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </div>
      </footer>
    </main>
  );
}
