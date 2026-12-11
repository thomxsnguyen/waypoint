"use client";
import { useEffect, useState } from "react";

export function DestinationPhoto({ destination }: { destination: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const title = encodeURIComponent(destination.trim().replace(/\s+/g, "_"));
    fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    })
      .then(async (response) => {
        if (!response.ok) return;
        const page = await response.json();
        const url = page.thumbnail?.source;
        if (!controller.signal.aborted && page.coordinates && typeof url === "string" && /^https:\/\/(thumb|upload)\.wikimedia\.org\//.test(url)) {
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [destination]);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="destination-photo" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setSrc("")} />;
}
