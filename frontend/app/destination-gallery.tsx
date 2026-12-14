"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const destinations = [
  [
    "kyoto-1600",
    "Higashiyama, Kyoto",
    "35°00′ N  135°47′ E",
    "A lantern-lit street leading to Yasaka Pagoda at dusk",
  ],
  [
    "paris",
    "Paris, France",
    "48°51′ N  2°18′ E",
    "The Eiffel Tower above the Seine at twilight",
  ],
  [
    "santorini",
    "Santorini, Greece",
    "36°28′ N  25°23′ E",
    "Whitewashed homes overlooking the Aegean Sea",
  ],
  [
    "new-york",
    "New York, USA",
    "40°43′ N  73°58′ W",
    "The Williamsburg Bridge and city skyline at sunset",
  ],
  [
    "manarola",
    "Manarola, Italy",
    "44°06′ N  9°44′ E",
    "Colorful houses on the cliffs of Cinque Terre",
  ],
  [
    "bali",
    "Tanah Lot, Bali",
    "8°37′ S  115°05′ E",
    "Waves breaking below a seaside temple at sunset",
  ],
];

export default function DestinationGallery() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(true);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPaused(motion.matches);
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        setIndex((current) => (current + 1) % destinations.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const [, name, coordinates] = destinations[index];
  return (
    <figure>
      <div className="land-photo">
        {destinations.map(([file, , , alt], i) => (
          <Image
            key={file}
            src={`/travel/${file}.webp`}
            alt={alt}
            aria-hidden={i !== index}
            data-current={i === index}
            fill
            unoptimized
            loading={i === 0 ? "eager" : "lazy"}
          />
        ))}
        <button
          type="button"
          className="gallery-toggle"
          data-paused={paused}
          aria-label={
            paused
              ? "Play destination slideshow"
              : "Pause destination slideshow"
          }
          onClick={() => setPaused(!paused)}
        />
      </div>
      <figcaption>
        {name} <span>{coordinates}</span>
      </figcaption>
    </figure>
  );
}
