import { Brand } from "@/components/brand";
import Link from "next/link";
import DestinationGallery from "./destination-gallery";
import SampleItinerary from "./sample-itinerary";
import "./landing.css";

export default function Home() {
  return (
    <main className="wp-landing journal">
      <nav className="land-nav">
        <Brand />
        <div>
          <Link href="#fieldnotes">Sample itinerary</Link>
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
      <SampleItinerary />
    </main>
  );
}
