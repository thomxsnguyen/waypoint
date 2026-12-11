"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useResource } from "@/lib/api";
import { waypointHelp } from "@/lib/waypoint-help";
import type { Trip, Day, SavedPlace } from "@/lib/types";
import { TripAssistant } from "./trip-assistant";

export function PublicAssistant() {
  const path = usePathname();
  return path === "/trips" || path.startsWith("/trips/") ? null : (
    <AssistantEntry />
  );
}

export function AssistantEntry({
  trip,
  trips,
  refresh,
}: {
  trip?: Trip;
  trips?: Trip[];
  refresh?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Trip | null>(null);
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const active = trip || chosen;
  if (open && active)
    return (
      <ConnectedAssistant
        key={active.id}
        trip={active}
        refresh={refresh}
        close={() => {
          setOpen(false);
          setChosen(null);
        }}
      />
    );
  return (
    <>
      <button
        className="assistant-launcher"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Ask Waypoint
      </button>
      {open && (
        <section
          id="trip-assistant"
          aria-label="Waypoint help"
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          <header>
            <strong>Ask Waypoint</strong>
            <button
              className="icon-button"
              aria-label="Close assistant"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </header>
          <div className="assistant-log" role="log">
            <p>Ask how to use Waypoint, or choose a trip for planning.</p>
            {history.map((line, i) => (
              <p key={i} data-role={i % 2 === 0 ? "You" : "Waypoint"}>
                {line}
              </p>
            ))}
            {trips?.map((t) => (
              <button
                key={t.id}
                className="secondary small"
                onClick={() => setChosen(t)}
              >
                {t.name}
              </button>
            ))}
            {trips === undefined && (
              <Link className="text-link" href="/trips">
                Open My trips →
              </Link>
            )}
            {trips?.length === 0 && (
              <p>Create a trip to start planning its days.</p>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              setHistory([
                ...history,
                draft,
                waypointHelp(draft) ||
                  "I can help you find places, export an itinerary, or use the organizer. For a personalized plan, choose a trip in My trips.",
              ]);
              setDraft("");
            }}
          >
            <input
              aria-label="Message Waypoint"
              value={draft}
              maxLength={500}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about Waypoint…"
            />
            <button disabled={!draft.trim()}>Send</button>
          </form>
        </section>
      )}
    </>
  );
}

function ConnectedAssistant({
  trip,
  refresh,
  close,
}: {
  trip: Trip;
  refresh?: () => void;
  close: () => void;
}) {
  const days = useResource<Day[]>(`/api/v1/trips/${trip.id}/days`);
  const places = useResource<SavedPlace[]>(`/api/v1/trips/${trip.id}/places`);
  const [selected, setSelected] = useState("");
  const day = days.data?.find((d) => d.id === selected) || days.data?.[0];
  if (!day || !places.data)
    return (
      <section id="trip-assistant" aria-label="Trip assistant">
        <header>
          <strong>{trip.name}</strong>
          <button onClick={close}>Close</button>
        </header>
        <p role="status">
          {days.error ||
            places.error ||
            (days.loading || places.loading
              ? "Loading your trip…"
              : "No itinerary days available.")}
        </p>
        {(days.error || places.error) && (
          <button
            onClick={() => {
              days.reload();
              places.reload();
            }}
          >
            Retry
          </button>
        )}
      </section>
    );
  function reload() {
    days.reload();
    places.reload();
    refresh?.();
  }
  return (
    <TripAssistant
      key={day.id}
      tripId={trip.id}
      day={day}
      places={places.data}
      reload={reload}
      onPlanSaved={(id) => {
        setSelected(id);
        reload();
      }}
      tripName={trip.name}
      onDismiss={close}
    />
  );
}
