"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const destinations = [
  [
    "kyoto-1600",
    "Higashiyama, Kyoto",
    "A lantern-lit street leading to Yasaka Pagoda at dusk",
  ],
  ["paris", "Paris, France", "The Eiffel Tower above the Seine at twilight"],
  [
    "santorini",
    "Santorini, Greece",
    "Whitewashed homes overlooking the Aegean Sea",
  ],
  [
    "new-york",
    "New York, USA",
    "The Williamsburg Bridge and city skyline at sunset",
  ],
  [
    "manarola",
    "Manarola, Italy",
    "Colorful houses on the cliffs of Cinque Terre",
  ],
  [
    "bali",
    "Tanah Lot, Bali",
    "Waves breaking below a seaside temple at sunset",
  ],
];

export default function DestinationGallery() {
  const [slide, setSlide] = useState(0);
  const index = slide % destinations.length;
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
      if (!document.hidden) setSlide((current) => current + 1);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const [, name] = destinations[index];
  return (
    <figure>
      <div className="land-photo">
        {destinations.map(([file, , alt], i) => {
          // Keep the outgoing photo for the fade and preload only the next one.
          const next = !paused && i === (slide + 1) % destinations.length;
          const previous = slide > 0 && i === (slide - 1) % destinations.length;
          if (i !== index && !next && !previous) return null;
          return (
            <Image
              key={file}
              src={`/travel/${file}.webp`}
              alt={alt}
              aria-hidden={i !== index}
              data-current={i === index}
              fill
              unoptimized
              loading={i === index ? "eager" : "lazy"}
              fetchPriority={i === index ? "high" : "low"}
            />
          );
        })}
      </div>
      <figcaption>{name}</figcaption>
    </figure>
  );
}
