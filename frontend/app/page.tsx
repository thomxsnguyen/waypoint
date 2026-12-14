import Link from "next/link";
import DestinationGallery from "./destination-gallery";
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
        <DestinationGallery />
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
