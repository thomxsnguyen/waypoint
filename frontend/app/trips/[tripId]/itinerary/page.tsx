"use client";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DiscoverPlaces } from "@/components/discover-places";
import { useTrip } from "@/components/trip-context";
import { ActivityForm } from "@/components/activity-form";
import { PlaceThumbnail } from "@/components/place-thumbnail";
import { TripAssistant } from "@/components/trip-assistant";
import { DayMap } from "@/components/day-map";
import { ErrorMessage, Modal } from "@/components/ui";
import { GoogleAttribution, PlaceInfo } from "@/components/place-info";
import { json, useAPI, useResource, useOrganizerUpdates } from "@/lib/api";
import { crossesMidnight, dateLabel, durationLabel } from "@/lib/dates";
import { DayBookings, dayReservations } from "@/components/day-bookings";
import type { Activity, Day, Organizer, SavedPlace } from "@/lib/types";
export default function Itinerary() {
  const { trip, dayMenu, revision } = useTrip();
  const owner = trip.role === "owner";
  const editable = owner || trip.role === "editor";
  const api = useAPI();
  const days = useResource<Day[]>(
    `/api/v1/trips/${trip.id}/days`,
    `${trip.start_date}:${trip.end_date}:${revision}`,
  );
  const places = useResource<SavedPlace[]>(
    `/api/v1/trips/${trip.id}/places`,
    String(trip.places_revision),
  );
  const organizerPath = owner ? `/api/v1/trips/${trip.id}/organizer` : null;
  const organizer = useResource<Organizer>(organizerPath);
  useOrganizerUpdates(organizerPath, organizer.reload);
  const params = useSearchParams();
  const dayId = params.get("day") || "";
  function setDayId(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("day", id);
    window.history.replaceState(null, "", url);
  }
  const [selected, setSelected] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(true);
  const [editing, setEditing] = useState<{
    dayId: string;
    activity?: Activity;
    suggestedStart?: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const day = days.data?.find((d) => d.id === dayId) || days.data?.[0];
  const bookings = day
    ? dayReservations(day.date, organizer.data?.reservations ?? [])
    : [];
  const dayNumber = day && days.data ? days.data.indexOf(day) + 1 : 0;
  const previousDay = days.data?.[dayNumber - 2];
  const nextDay = days.data?.[dayNumber];
  function chooseDay(id: string) {
    setDayId(id);
    setSelected(null);
    setNotice("");
    setError("");
  }
  const [planning, setPlanning] = useState("");
  async function planDay() {
    if (!day || planning || busy) return;
    setPlanning(day.id);
    setError("");
    setNotice("");
    try {
      const outcome = await api<{ skipped: "reservations" } | undefined>(
        `/api/v1/trips/${trip.id}/days/${day.id}/generate-plan`,
        json("POST", {}),
      );
      setNotice(
        outcome?.skipped === "reservations"
          ? `Day ${dayNumber} has no room for extra visits between 9 am and 5 pm. Your bookings are unchanged.`
          : `Day ${dayNumber} planned and saved.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPlanning("");
      days.reload();
      places.reload();
      organizer.reload();
    }
  }
  const placeById = useMemo(
    () => new Map(places.data?.map((p) => [p.id, p])),
    [places.data],
  );
  const markers = useMemo(
    () =>
      day?.activities.flatMap((a) => {
        const p = placeById.get(a.saved_place_id)?.details;
        return p?.location
          ? [
              {
                activityId: a.id,
                name: a.name || p.name,
                position: a.position,
                ...p.location,
              },
            ]
          : [];
      }) || [],
    [day, placeById],
  );
  useEffect(() => {
    if (selected)
      document.getElementById(`activity-${selected}`)?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
        block: "nearest",
      });
  }, [selected]);
  async function mutate(path: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, json(method, body));
      days.reload();
      setNotice("Changes saved.");
    } catch (e) {
      setError((e as Error).message);
      days.reload();
    } finally {
      setBusy(false);
    }
  }
  function move(index: number, direction: number) {
    if (!day || !editable) return;
    const ids = day.activities.map((a) => a.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + direction, 0, moved);
    void mutate(`/api/v1/days/${day.id}/order`, "PUT", {
      activity_ids: ids,
      revision: day.revision,
    });
  }
  return (
    <>
      <section id="discover" aria-label="Discover and save places">
        <DiscoverPlaces
          key={trip.role + ":" + params.get("places")}
          initialPanel={
            params.get("places") === "saved"
              ? "saved"
              : params.get("places") === "search"
                ? "search"
                : null
          }
          organizer={organizer}
          saved={places}
          days={days}
          dayId={day?.id || ""}
          onScheduled={(id) => {
            setDayId(id);
            days.reload();
          }}
        />
      </section>
      <section id="schedule" aria-label="Daily itinerary">
        <div className="section-heading">
          <div>
            <h2>Your itinerary</h2>
          </div>
          <div>
            <Link className="text-link" href={`/trips/${trip.id}/export`}>
              Export itinerary
            </Link>
          </div>
        </div>
        <ErrorMessage
          message={error || days.error || places.error}
          retry={() => {
            days.reload();
            places.reload();
          }}
        />
        {dayMenu && days.data?.length
          ? createPortal(
              <section className="day-menu" aria-label="Choose itinerary day">
                <h2>Your trip</h2>
                <div className="day-tabs">
                  {days.data?.map((d, i) => (
                    <button
                      className={
                        day?.id === d.id ? "day-tab active" : "day-tab"
                      }
                      aria-pressed={day?.id === d.id}
                      key={d.id}
                      onClick={() => chooseDay(d.id)}
                    >
                      Day {i + 1} ·{" "}
                      {dateLabel(d.date, { month: "short", day: "numeric" })}
                    </button>
                  ))}
                </div>
              </section>,
              dayMenu,
            )
          : null}
        {days.loading ? (
          <p role="status">Loading itinerary…</p>
        ) : (
          day && (
            <>
              {days.data && days.data.length > 1 && (
                <nav
                  className="day-switcher"
                  aria-label="Browse itinerary days"
                >
                  <button
                    type="button"
                    aria-label="Previous day"
                    disabled={!previousDay}
                    onClick={() => previousDay && chooseDay(previousDay.id)}
                  >
                    ←
                  </button>
                  <div aria-live="polite">
                    <strong>
                      Day {dayNumber} of {days.data.length}
                    </strong>
                    <span>
                      {dateLabel(day.date, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Next day"
                    disabled={!nextDay}
                    onClick={() => nextDay && chooseDay(nextDay.id)}
                  >
                    →
                  </button>
                </nav>
              )}
              <div className="workspace-controls">
                <button
                  className="secondary small"
                  aria-expanded={mapOpen}
                  onClick={() => setMapOpen(!mapOpen)}
                >
                  {mapOpen ? "Hide map" : "Show map"}
                </button>
              </div>
              <div className={mapOpen ? "itinerary-grid" : "timeline-only"}>
                <section>
                  <div className="row day-heading">
                    <div>
                      <h3>
                        Day {dayNumber} —{" "}
                        {dateLabel(day.date, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                      </h3>
                      <p className="muted small">
                        {trip.destination} · {day.activities.length}{" "}
                        {day.activities.length === 1
                          ? "activity"
                          : "activities"}
                      </p>
                    </div>
                    {editable && (
                      <button
                        className="small"
                        disabled={busy}
                        onClick={() => setEditing({ dayId: day.id })}
                      >
                        ＋ Add activity
                      </button>
                    )}
                  </div>
                  <DayBookings
                    tripId={trip.id}
                    key={[
                      trip.timezone,
                      trip.destination,
                      organizer.data?.revision,
                    ].join("/")}
                    dayId={day.id}
                    events={bookings}
                    organizer={organizer.data}
                    activities={day.activities}
                    previous={previousDay?.activities ?? []}
                    titleFor={(a) =>
                      a.name ||
                      placeById.get(a.saved_place_id)?.details?.name ||
                      "Activity"
                    }
                    review={(activity, suggestedStart) =>
                      setEditing({ dayId: day.id, activity, suggestedStart })
                    }
                  />
                  <ErrorMessage
                    message={organizer.error}
                    retry={organizer.reload}
                  />
                  <p className="success save-status" role="status">
                    {busy ? "Saving…" : notice}
                  </p>
                  {day.activities.length === 0 ? (
                    <div className="empty panel">
                      <span className="empty-icon" aria-hidden="true">
                        ↗
                      </span>
                      <h3>
                        {bookings.length
                          ? "No extra activities planned."
                          : editable
                            ? "A fresh day, all yours."
                            : "No activities planned yet."}
                      </h3>
                      {owner && (
                        <>
                          <p>
                            Add an activity or let Waypoint plan around timed
                            bookings.
                          </p>
                          <button
                            className="small"
                            disabled={
                              busy ||
                              !!planning ||
                              organizer.loading ||
                              !!organizer.error
                            }
                            onClick={() => void planDay()}
                          >
                            {planning === day.id
                              ? "Planning your day…"
                              : "Plan this day"}
                          </button>
                        </>
                      )}
                      {!places.data?.length && (
                        <Link className="text-link" href="#discover">
                          Discover places →
                        </Link>
                      )}
                    </div>
                  ) : (
                    <ol className="activity-list">
                      {day.activities.map((activity, i) => {
                        const p = placeById.get(activity.saved_place_id);
                        return (
                          <li
                            key={activity.id}
                            draggable={editable && !busy}
                            onDragStart={(e) =>
                              e.dataTransfer.setData(
                                "application/x-waypoint-stop",
                                activity.id,
                              )
                            }
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const from = day.activities.findIndex(
                                (a) =>
                                  a.id ===
                                  e.dataTransfer.getData(
                                    "application/x-waypoint-stop",
                                  ),
                              );
                              if (!busy && from >= 0 && from !== i)
                                move(from, i - from);
                            }}
                            id={`activity-${activity.id}`}
                            className={`activity-card panel ${selected === activity.id ? "selected" : ""}`}
                          >
                            <div className="activity-top">
                              <span className="stop-number">{i + 1}</span>
                              <div className="activity-time">
                                <strong>
                                  {activity.start_time || "Any time"}
                                </strong>
                                <span>
                                  {durationLabel(activity.duration_minutes)}
                                </span>
                              </div>
                              <button
                                className="activity-title"
                                aria-pressed={selected === activity.id}
                                onClick={() => setSelected(activity.id)}
                              >
                                {activity.name ||
                                  p?.details?.name ||
                                  (activity.saved_place_id
                                    ? "Saved place (details unavailable)"
                                    : "Untitled activity")}
                              </button>
                            </div>
                            <div className="activity-body">
                              {p?.details ? (
                                <div className="activity-place">
                                  {p.details.photo && (
                                    <PlaceThumbnail
                                      key={p.details.photo.name}
                                      place={p.details}
                                    />
                                  )}
                                  <div>
                                    <PlaceInfo
                                      destination={trip.destination}
                                      place={p.details}
                                    />
                                  </div>
                                </div>
                              ) : activity.saved_place_id ? (
                                <p className="muted">
                                  Place details are unavailable.
                                </p>
                              ) : null}
                              {activity.notes && (
                                <p className="note">{activity.notes}</p>
                              )}
                              {crossesMidnight(
                                activity.start_time,
                                activity.duration_minutes,
                              ) && (
                                <p className="warning">
                                  This activity ends after midnight. It stays on
                                  this day.
                                </p>
                              )}
                              {editable && (
                                <div className="activity-actions">
                                  <div className="actions">
                                    <button
                                      className="small quiet"
                                      onClick={() =>
                                        setEditing({ dayId: day.id, activity })
                                      }
                                    >
                                      Edit
                                    </button>
                                    <button
                                      className="small quiet danger"
                                      disabled={busy}
                                      onClick={() =>
                                        mutate(
                                          `/api/v1/activities/${activity.id}?revision=${activity.revision}`,
                                          "DELETE",
                                        )
                                      }
                                    >
                                      Remove
                                    </button>
                                  </div>
                                  <div className="actions">
                                    <button
                                      className="icon-button"
                                      aria-label={`Move activity ${i + 1} up`}
                                      disabled={i === 0 || busy}
                                      onClick={() => move(i, -1)}
                                    >
                                      ↑
                                    </button>
                                    <button
                                      className="icon-button"
                                      aria-label={`Move activity ${i + 1} down`}
                                      disabled={
                                        i === day.activities.length - 1 || busy
                                      }
                                      onClick={() => move(i, 1)}
                                    >
                                      ↓
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  <GoogleAttribution />
                </section>
                {mapOpen && (
                  <DayMap
                    activities={markers}
                    selected={selected}
                    onSelect={setSelected}
                  />
                )}
              </div>
            </>
          )
        )}
      </section>
      {owner && day && (
        <TripAssistant
          key={day.id}
          tripId={trip.id}
          day={day}
          places={places.data || []}
          reload={days.reload}
          onPlanSaved={(id) => {
            setDayId(id);
            days.reload();
            places.reload();
            setNotice("Day plan saved.");
          }}
        />
      )}
      {editable && editing && day && (
        <Modal
          title={editing.activity ? "Edit activity" : "Add to your day"}
          onClose={() => setEditing(null)}
        >
          <ActivityForm
            activity={editing.activity}
            suggestedStart={editing.suggestedStart}
            onConflict={days.reload}
            dayId={editing.dayId}
            days={days.data || []}
            places={places.data || []}
            onSaved={() => {
              // A slow save may finish after the traveler opened a new draft.
              setEditing((current) => (current === editing ? null : current));
              days.reload();
              setNotice("Changes saved.");
            }}
          />
        </Modal>
      )}
    </>
  );
}
