"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ui";
import { APIError, json, useAPI } from "@/lib/api";
import styles from "@/components/trip-share.module.css";

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export default function JoinTrip() {
  // Keep the invitation out of request URLs. Joining requires an explicit
  // action so opening a shared link never consumes it on its own.
  const token = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => null,
  );
  const api = useAPI();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !token) return;
    const name = String(
      new FormData(event.currentTarget).get("name") || "",
    ).trim();
    if (!name) {
      setError("Enter a name so the trip owner can recognize you.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api<{ trip_id: string }>(
        "/api/v1/trip-invites/accept",
        json("POST", { token, display_name: name }),
      );
      router.replace(`/trips/${encodeURIComponent(result.trip_id)}/itinerary`);
    } catch (e) {
      setError(
        e instanceof APIError && e.status === 404
          ? "This link may have expired, been revoked or already been used. Ask the trip owner for a new link."
          : (e as Error).message,
      );
      setBusy(false);
    }
  }

  return (
    <main className="container">
      <section className={styles.join}>
        <p className="eyebrow">Trip invitation</p>
        <h1>You’re invited.</h1>
        {token === null ? (
          <p role="status">Opening invitation…</p>
        ) : !token ? (
          <p>
            This link is incomplete. Reopen the full invitation sent by the trip
            owner.
          </p>
        ) : (
          <form onSubmit={accept}>
            <p>
              Choose a name the trip owner will recognize. Only they’ll see it.
            </p>
            <label>
              Your name
              <input
                required
                name="name"
                autoComplete="nickname"
                maxLength={50}
                disabled={busy}
              />
            </label>
            <ErrorMessage message={error} />
            <button disabled={busy}>{busy ? "Joining…" : "Join trip"}</button>
          </form>
        )}
        <Link className="text-link" href="/trips">
          Go to my trips
        </Link>
      </section>
    </main>
  );
}
