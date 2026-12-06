"use client";
import { useEffect, useState, type FormEvent } from "react";
import { PlaceThumbnail } from "@/components/place-thumbnail";
import { ActivityForm } from "@/components/activity-form";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage, Modal } from "@/components/ui";
import { GoogleAttribution, PlaceInfo } from "@/components/place-info";
import { json, useAPI, useResource } from "@/lib/api";
import type { Day, Organizer, Place, SavedPlace } from "@/lib/types";
export function DiscoverPlaces({
  saved,
  days,
  dayId,
  onScheduled,
}: {
  saved: ReturnType<typeof useResource<SavedPlace[]>>;
  days: ReturnType<typeof useResource<Day[]>>;
  dayId: string;
  onScheduled: (id: string) => void;
}) {
  const { trip } = useTrip();
  const api = useAPI();
  const organizer = useResource<Organizer>(
    `/api/v1/trips/${trip.id}/organizer`,
  );
  const [selected, setSelected] = useState("");
  const destinations = [
    ...new Set([trip.destination, ...(organizer.data?.destinations ?? [])]),
  ];
  const destination = destinations.includes(selected)
    ? selected
    : trip.destination;
  const [query, setQuery] = useState("");
  const yelpSearch = new URLSearchParams({
    find_desc: query.trim() || "restaurants",
    find_loc: destination,
  });
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<SavedPlace | null>(null);
  const [scheduling, setScheduling] = useState<SavedPlace | null>(null);
  const [removing, setRemoving] = useState<SavedPlace | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    const q = query.trim();
    const timer = setTimeout(() => {
      if (q.length < 2) {
        setResults(null);
        setSearchError("");
        setSearching(false);
        return;
      }
      setSearching(true);
      setSearchError("");
      api<Place[]>(
        `/api/v1/places/search?trip_id=${trip.id}&destination=${encodeURIComponent(destination)}&q=${encodeURIComponent(q)}`,
        { signal: abort.signal },
      )
        .then(setResults)
        .catch((e) => {
          if (!abort.signal.aborted) setSearchError(e.message);
        })
        .finally(() => {
          if (!abort.signal.aborted) setSearching(false);
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, trip.id, api, destination]);
  async function mutate(
    id: string,
    path: string,
    method: string,
    body?: unknown,
  ) {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      await api(path, json(method, body));
      saved.reload();
      if (method === "DELETE") days.reload();
      setNotice(method === "DELETE" ? "Place removed." : "Saved to your trip.");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }
  async function saveNotes(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const notes = new FormData(e.currentTarget).get("notes");
    if (
      await mutate(
        editing.id,
        `/api/v1/trips/${trip.id}/places/${editing.id}`,
        "PATCH",
        { notes },
      )
    )
      setEditing(null);
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Collect a little inspiration</p>
          <h2>Find your favorite places</h2>
        </div>
        {destinations.length > 1 ? (
          <label>
            Search destination
            <select
              value={destination}
              onChange={(e) => {
                setSelected(e.target.value);
                setResults(null);
              }}
            >
              {destinations.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className="muted">Searching near {destination}</span>
        )}
      </div>
      <div className="discovery-grid">
        <section>
          <label className="search-label">
            Search places
            <input
              type="search"
              value={query}
              maxLength={200}
              onChange={(e) => {
                setQuery(e.target.value);
                setResults(null);
              }}
              placeholder="Try museums, ramen, or a place name…"
            />
          </label>
          <a
            className="text-link small"
            href={`https://www.yelp.com/search?${yelpSearch}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Search on Yelp ↗
          </a>
          <GoogleAttribution />
          <ErrorMessage message={searchError} />
          {searching ? (
            <p role="status">Finding places…</p>
          ) : results?.length === 0 ? (
            <div className="empty panel">
              <h3>No places found</h3>
              <p>Try a more specific name or a different search.</p>
            </div>
          ) : results === null ? (
            <div className="empty panel search-empty">
              <span className="empty-icon" aria-hidden="true">
                ⌖
              </span>
              <h3>A great day starts with a place.</h3>
              <p>
                Search for attractions, restaurants, landmarks, or somewhere to
                stay.
              </p>
            </div>
          ) : (
            <div className="place-list">
              {results.map((place) => {
                const savedPlace = saved.data?.find(
                  (p) => p.provider_place_id === place.provider_place_id,
                );
                return (
                  <article
                    className="panel place-card"
                    key={place.provider_place_id}
                  >
                    <PlaceThumbnail key={place.photo?.name} place={place} />
                    <div className="place-content">
                      <h3>{place.name}</h3>
                      <PlaceInfo destination={destination} place={place} />
                      <div className="actions">
                        <button
                          className="small secondary"
                          disabled={Boolean(busy) || Boolean(savedPlace)}
                          onClick={() =>
                            mutate(
                              place.provider_place_id,
                              `/api/v1/trips/${trip.id}/places`,
                              "POST",
                              { provider_place_id: place.provider_place_id },
                            )
                          }
                        >
                          {savedPlace
                            ? "✓ Saved"
                            : busy === place.provider_place_id
                              ? "Saving…"
                              : "＋ Save to trip"}
                        </button>
                        {savedPlace && (
                          <button
                            className="small"
                            onClick={() => setScheduling(savedPlace)}
                          >
                            Add to itinerary
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        <aside className="saved-panel">
          <div className="row">
            <h2>Saved places</h2>
            <span className="count">{saved.data?.length ?? 0}</span>
          </div>
          <p className="muted">Your collection for this trip.</p>
          <ErrorMessage message={error || saved.error} retry={saved.reload} />
          <p role="status" className="success">
            {notice}
          </p>
          {saved.loading ? (
            <p role="status">Loading saved places…</p>
          ) : saved.data?.length === 0 ? (
            <div className="empty">
              <p>
                Your collection is waiting.
                <br />
                Save a place to get started.
              </p>
            </div>
          ) : (
            saved.data?.map((place) => (
              <article className="saved-card" key={place.id}>
                <h3>{place.details?.name || "Saved place"}</h3>
                {place.details ? (
                  <PlaceInfo destination={destination} place={place.details} />
                ) : (
                  <p className="muted">
                    Place details are temporarily unavailable. Your saved place
                    and notes are safe.
                  </p>
                )}
                {place.notes && <p className="note">{place.notes}</p>}
                <div className="actions">
                  <button
                    className="small secondary"
                    onClick={() => setScheduling(place)}
                  >
                    Schedule
                  </button>
                  <button
                    className="small quiet"
                    onClick={() => setEditing(place)}
                  >
                    Edit notes
                  </button>
                  <button
                    className="small quiet danger"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setError("");
                      setRemoving(place);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))
          )}
        </aside>
      </div>
      {scheduling && (
        <Modal
          title="Schedule a saved place"
          onClose={() => setScheduling(null)}
        >
          <SchedulePlace
            days={days}
            initialDay={dayId}
            place={scheduling}
            onSaved={(id) => {
              onScheduled(id);
              setScheduling(null);
              setNotice("Activity added to your itinerary.");
            }}
          />
        </Modal>
      )}
      {removing && (
        <Modal
          title="Remove saved place?"
          onClose={() => !busy && setRemoving(null)}
        >
          <p>
            Removing{" "}
            <strong>{removing.details?.name || "this saved place"}</strong> will
            also remove all of its activities from this trip’s itinerary.
          </p>
          <ErrorMessage message={error} />
          <div className="actions">
            <button
              className="secondary"
              disabled={Boolean(busy)}
              onClick={() => setRemoving(null)}
            >
              Keep place
            </button>
            <button
              className="danger-fill"
              disabled={Boolean(busy)}
              onClick={async () => {
                if (
                  await mutate(
                    removing.id,
                    `/api/v1/trips/${trip.id}/places/${removing.id}`,
                    "DELETE",
                  )
                ) {
                  setRemoving(null);
                }
              }}
            >
              {busy ? "Removing…" : "Remove place"}
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <Modal title="Place notes" onClose={() => setEditing(null)}>
          <form onSubmit={saveNotes}>
            <ErrorMessage message={error} />
            <label>
              Notes
              <textarea
                name="notes"
                rows={4}
                maxLength={5000}
                defaultValue={editing.notes}
              />
            </label>
            <button disabled={Boolean(busy)}>
              {busy ? "Saving…" : "Save notes"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

function SchedulePlace({
  days,
  initialDay,
  place,
  onSaved,
}: {
  days: ReturnType<typeof useResource<Day[]>>;
  initialDay: string;
  place: SavedPlace;
  onSaved: (dayId: string) => void;
}) {
  const [selected, setSelected] = useState(initialDay);
  if (days.error)
    return <ErrorMessage message={days.error} retry={days.reload} />;
  if (!days.data?.length)
    return (
      <p role="status">
        {days.loading ? "Loading trip days…" : "No trip days available."}
      </p>
    );
  const dayId = selected || days.data[0].id;
  return (
    <>
      <label>
        Itinerary day
        <select value={dayId} onChange={(e) => setSelected(e.target.value)}>
          {days.data.map((d) => (
            <option key={d.id} value={d.id}>
              {d.date}
            </option>
          ))}
        </select>
      </label>
      <ActivityForm
        dayId={dayId}
        initialPlaceId={place.id}
        places={[place]}
        onSaved={() => onSaved(dayId)}
      />
    </>
  );
}
