import Link from "next/link";
import "./landing.css";

export default function Home() {
  return (
    <main className="wp-landing journal">
      <nav className="land-nav">
        <Link className="land-logo" href="/">
          waypoint<span>.</span>
        </Link>
        <div>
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
      <footer className="land-footer">
        <Link className="land-logo" href="/">
          waypoint<span>.</span>
        </Link>
        <div>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </div>
      </footer>
    </main>
  );
}
