"use client";
import { useEffect, useState, useRef } from "react";
import { useAPI } from "@/lib/api";
import type { Place } from "@/lib/types";

export function PlaceThumbnail({ place }: { place: Place }) {
  const api = useAPI();
  const node = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState("");
  const name = place.photo?.name;
  useEffect(() => {
    if (!name || !node.current) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      api<string>("/api/v1/places/photo?" + new URLSearchParams({ name }), {
        signal: controller.signal,
      })
        .then((url) => {
          if (!controller.signal.aborted) setSrc(url);
        })
        .catch(() => {
          /* Keep the place icon when the provider cannot supply a photo. */
        });
    });
    observer.observe(node.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [api, name]);
  return (
    <div ref={node} className={src ? "place-thumbnail" : "place-symbol"}>
      {src ? (
        <>
          {/* The provider returns a short-lived URL; display it directly without image caching. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={place.name}
            width={104}
            height={80}
            onError={() => setSrc("")}
          />
          {place.photo?.authors.map((author, i) => (
            <small key={i}>
              {author.url.startsWith("https://") ? (
                <a href={author.url} target="_blank" rel="noreferrer">
                  {author.name}
                </a>
              ) : (
                author.name
              )}
            </small>
          ))}
        </>
      ) : (
        <span aria-hidden="true">⌖</span>
      )}
    </div>
  );
}
