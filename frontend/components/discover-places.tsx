"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PlaceThumbnail } from "@/components/place-thumbnail";
import { ActivityForm } from "@/components/activity-form";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage, Modal } from "@/components/ui";
import { GoogleAttribution, PlaceInfo } from "@/components/place-info";
import { json, useAPI, useResource } from "@/lib/api";
import type { Day, Organizer, Place, SavedPlace } from "@/lib/types";
export function DiscoverPlaces({
  saved,
  organizer,
  days,
  dayId,
  initialPanel,
  onScheduled,
}: {
  organizer: ReturnType<typeof useResource<Organizer>>;
  saved: ReturnType<typeof useResource<SavedPlace[]>>;
  days: ReturnType<typeof useResource<Day[]>>;
  initialPanel?: "search" | "saved" | null;
  dayId: string;
  onScheduled: (id: string) => void;
}) {
  const { trip } = useTrip();
  const editable = trip.role === "editor" || trip.role === "owner";
  const api = useAPI();
  const dayIndex = days.data?.findIndex((d) => d.id === dayId) ?? -1;
  const day = days.data?.[dayIndex];
  const [selected, setSelected] = useState("");
  const destinations = [
    ...new Set([trip.destination, ...(organizer.data?.destinations ?? [])]),
  ];
  const destination = destinations.includes(selected)
    ? selected
    : trip.destination;
  const [panel, setPanel] = useState<"search" | "saved" | null>(
    initialPanel || null,
  );
  const [query, setQuery] = useState("");
  const yelpSearch = new URLSearchParams({
    find_desc: query.trim() || "restaurants",
    find_loc: destination,
  });
  const [results, setResults] = useState<Place[] | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const dropdown = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!filtersOpen) return;
    function dismiss(event: Event) {
      if (
        event.target instanceof Node &&
        !dropdown.current?.contains(event.target)
      )
        setFiltersOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [filtersOpen]);
  const [rating, setRating] = useState(0);
  const [reviews, setReviews] = useState(0);
  const filterCount = Number(rating > 0) + Number(reviews > 0);
  const matches = results?.filter(
    (place) =>
      (place.rating ?? 0) >= rating &&
      (place.user_rating_count ?? 0) >= reviews,
  );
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
  async function addToDay(place: Place) {
    if (!day || busy) return;
    setBusy("add:" + place.provider_place_id);
    setNotice("");
    setError("");
    try {
      await api(
        `/api/v1/days/${day.id}/activities`,
        json("POST", {
          provider_place_id: place.provider_place_id,
        }),
      );
      setNotice(
        `${place.name} added to Day ${dayIndex + 1}. You can set a time in your itinerary.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      // The server may have committed before a connection was lost.
      saved.reload();
      days.reload();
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
      <div className="discovery-heading">
        <h2>Explore places</h2>
        <div
          className="filter-dropdown"
          ref={dropdown}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filtersOpen) {
              setFiltersOpen(false);
              trigger.current?.focus();
            }
          }}
        >
          <button
            ref={trigger}
            type="button"
            className="filter-trigger"
            aria-expanded={filtersOpen}
            aria-controls="place-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            Filters{filterCount > 0 && ` (${filterCount})`}
          </button>
          <div id="place-filters" hidden={!filtersOpen}>
            <label>
              Minimum rating
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
              >
                <option value={0}>Any rating</option>
                {[3, 4, 4.5].map((value) => (
                  <option key={value} value={value}>
                    {value}+ stars
                  </option>
                ))}
              </select>
            </label>
            <label>
              Review count
              <select
                value={reviews}
                onChange={(e) => setReviews(Number(e.target.value))}
              >
                <option value={0}>Any number</option>
                {[10, 50, 100, 500].map((value) => (
                  <option key={value} value={value}>
                    {value}+ reviews
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="quiet small"
              disabled={!filterCount}
              onClick={() => {
                setRating(0);
                setReviews(0);
              }}
            >
              Clear filters
            </button>
          </div>
        </div>
      </div>
      <div role="search" aria-label="Trip places" className="planner-search">
        <div className="place-query">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10.5" cy="10.5" r="7" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            type="search"
            aria-label="Search places"
            placeholder={`Search places in ${destination}`}
            value={query}
            maxLength={200}
            onFocus={() => setPanel("search")}
            onClick={() => setPanel("search")}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setPanel(null);
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setResults(null);
              setPanel("search");
            }}
          />
        </div>
        {destinations.length > 1 && (
          <select
            aria-label="Search destination"
            value={destination}
            onChange={(e) => {
              setSelected(e.target.value);
              setResults(null);
              setPanel("search");
            }}
          >
            {destinations.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        )}
      </div>
      <ErrorMessage message={error || saved.error} retry={saved.reload} />
      {notice && (
        <p role="status" className="success">
          {notice}
        </p>
      )}
      {panel === "search" && query.trim().length >= 2 && (
        <section className="planner-results" aria-label="Place search results">
          <div className="row">
            <a
              className="text-link small"
              href={`https://www.yelp.com/search?${yelpSearch}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Search on Yelp ↗
            </a>
            <button
              type="button"
              className="small quiet"
              onClick={() => setPanel(null)}
            >
              Close results
            </button>
          </div>
          <GoogleAttribution />
          <ErrorMessage message={searchError} />
          {searching ? (
            <p role="status">Finding places…</p>
          ) : results?.length === 0 ? (
            <div className="empty panel">
              <h3>No places found</h3>
              <p>Try a more specific name or a different search.</p>
            </div>
          ) : !matches ? null : matches.length === 0 ? (
            <p role="status">
              No places match your filters. Try a lower rating or fewer reviews.
            </p>
          ) : (
            <div className="place-list">
              {matches.map((place) => {
                const savedPlace = saved.data?.find(
                  (p) => p.provider_place_id === place.provider_place_id,
                );
                const onDay =
                  savedPlace &&
                  day?.activities.some(
                    (a) => a.saved_place_id === savedPlace.id,
                  );
                return (
                  <article
                    className="panel place-card"
                    key={place.provider_place_id}
                  >
                    <PlaceThumbnail key={place.photo?.name} place={place} />
                    <div className="place-content">
                      <h3>{place.name}</h3>
                      <PlaceInfo
                        destination={destination}
                        place={place}
                        collapsible
                      />
                    </div>
                    {editable && (
                      <div className="place-actions">
                        {day && (
                          <button
                            className="small"
                            disabled={Boolean(busy) || Boolean(onDay)}
                            onClick={() => void addToDay(place)}
                          >
                            {onDay
                              ? `✓ On Day ${dayIndex + 1}`
                              : busy === "add:" + place.provider_place_id
                                ? "Adding…"
                                : `＋ Add to Day ${dayIndex + 1}`}
                          </button>
                        )}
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
                            className="small quiet"
                            disabled={Boolean(busy)}
                            onClick={() => setScheduling(savedPlace)}
                          >
                            Add to itinerary
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
      <aside
        className="saved-panel"
        id="planner-saved"
        aria-label="Saved places"
        hidden={panel !== "saved"}
      >
        <button
          type="button"
          className="small quiet"
          onClick={() => setPanel(null)}
        >
          Close saved places
        </button>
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
              {editable && (
                <div className="actions">
                  <button
                    className="small secondary"
                    onClick={() => setScheduling(place)}
                  >
                    Schedule
                  </button>
                  {trip.role === "owner" && (
                    <>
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
                    </>
                  )}
                </div>
              )}
            </article>
          ))
        )}
        {!!saved.data?.length && <GoogleAttribution />}
      </aside>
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
