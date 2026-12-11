"use client";
import { useEffect, useState } from "react";

// Only public destination metadata is shared. Bound the cache for long sessions.
const photos = new Map<string, Promise<string>>();
function lookup(destination: string) {
  const title = encodeURIComponent(destination.trim().replace(/\s+/g, "_"));
  const existing = photos.get(title);
  if (existing) return existing;
  const pending = fetch(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${title}`,
    {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(8000),
    },
  )
    .then(async (response) => {
      if (response.status === 404) return "";
      if (!response.ok) throw new Error("Photo unavailable");
      const page = await response.json();
      const url = page.thumbnail?.source;
      return page.coordinates &&
        typeof url === "string" &&
        /^https:\/\/(thumb|upload)\.wikimedia\.org\//.test(url)
        ? url
        : "";
    })
    .catch(() => {
      if (photos.get(title) === pending) photos.delete(title);
      return "";
    });
  if (photos.size >= 100) photos.delete(photos.keys().next().value!);
  photos.set(title, pending);
  return pending;
}
export function DestinationPhoto({ destination }: { destination: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    lookup(destination).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [destination]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="destination-photo"
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setSrc("")}
    />
  );
}
