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
import { RoutePreview } from "@/components/route-preview";
import { DayScenario } from "@/components/day-scenario";
import { DayMap } from "@/components/day-map";
import { ErrorMessage, Modal } from "@/components/ui";
import { GoogleAttribution, PlaceInfo } from "@/components/place-info";
import { json, useAPI, useResource } from "@/lib/api";
import { crossesMidnight, dateLabel } from "@/lib/dates";
import type { Activity, Day, SavedPlace } from "@/lib/types";
export default function Itinerary() {
  const { trip, dayMenu } = useTrip();
  const api = useAPI();
  const days = useResource<Day[]>(
    `/api/v1/trips/${trip.id}/days`,
    `${trip.start_date}:${trip.end_date}`,
  );
  const places = useResource<SavedPlace[]>(`/api/v1/trips/${trip.id}/places`);
  const params = useSearchParams();
  const dayId = params.get("day") || "";
  function setDayId(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("day", id);
    window.history.replaceState(null, "", url);
  }
  const [selected, setSelected] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(true);
  const [editing, setEditing] = useState<Activity | "new" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const day = days.data?.find((d) => d.id === dayId) || days.data?.[0];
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
                name: p.name,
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
      document
        .getElementById(`activity-${selected}`)
        ?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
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
    if (!day) return;
    const ids = day.activities.map((a) => a.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + direction, 0, moved);
    void mutate(`/api/v1/days/${day.id}/order`, "PUT", { activity_ids: ids });
  }
  return (
    <>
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
                      onClick={() => {
                        setDayId(d.id);
                        setSelected(null);
                        setNotice("");
                      }}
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
              <div className="workspace-controls">
                <a className="text-link" href="#discover">
                  Explore places
                </a>
                <a className="text-link" href="#simulation">
                  Simulation
                </a>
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
                        Day {(days.data?.indexOf(day) ?? 0) + 1} —{" "}
                        {dateLabel(day.date, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                      </h3>
                      <p className="muted small">
                        {trip.destination} ·{" "}
                        {day.activities.length}{" "}
                        {day.activities.length === 1
                          ? "activity"
                          : "activities"}
                      </p>
                    </div>
                    <button
                      className="small"
                      disabled={!places.data?.length || busy}
                      onClick={() => setEditing("new")}
                    >
                      ＋ Add activity
                    </button>
                  </div>
                  <p className="success save-status" role="status">
                    {busy ? "Saving…" : notice}
                  </p>
                  {day.activities.length === 0 ? (
                    <div className="empty panel">
                      <span className="empty-icon" aria-hidden="true">
                        ↗
                      </span>
                      <h3>A fresh day, all yours.</h3>
                      <p>
                        Add a place from your saved collection to start this
                        day.
                      </p>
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
                            draggable={!busy}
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
                              <button
                                className="activity-title"
                                aria-pressed={selected === activity.id}
                                onClick={() => setSelected(activity.id)}
                              >
                                {p?.details?.name ||
                                  "Saved place (details unavailable)"}
                              </button>
                              <span className="activity-time">
                                {activity.start_time || "Any time"}
                              </span>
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
                              ) : (
                                <p className="muted">
                                  Place details are unavailable. You can still
                                  edit this activity.
                                </p>
                              )}
                              <span className="duration">
                                ◷ {activity.duration_minutes} min
                              </span>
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
                              <div className="activity-actions">
                                <div className="actions">
                                  <button
                                    className="small quiet"
                                    onClick={() => setEditing(activity)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="small quiet danger"
                                    disabled={busy}
                                    onClick={() =>
                                      mutate(
                                        `/api/v1/activities/${activity.id}`,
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
              <RoutePreview
                key={"route" + day.id}
                day={day}
                markers={markers}
                busy={busy}
                save={(activity_ids) =>
                  void mutate(`/api/v1/days/${day.id}/order`, "PUT", {
                    activity_ids,
                  })
                }
              />
              <DayScenario
                key={day.id}
                day={day}
                places={placeById}
                reload={days.reload}
              />
            </>
          )
        )}
      </section>
      <section id="discover" aria-label="Discover and save places">
        <DiscoverPlaces
          key={params.get("places")}
          initialPanel={
            params.get("places") === "saved"
              ? "saved"
              : params.get("places") === "search"
                ? "search"
                : null
          }
          saved={places}
          days={days}
          dayId={day?.id || ""}
          onScheduled={(id) => {
            setDayId(id);
            days.reload();
          }}
        />
      </section>
      {day && (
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
      {editing && day && (
        <Modal
          title={editing === "new" ? "Add to your day" : "Edit activity"}
          onClose={() => setEditing(null)}
        >
          <ActivityForm
            activity={editing === "new" ? undefined : editing}
            dayId={day.id}
            days={days.data || []}
            places={places.data || []}
            onSaved={() => {
              setEditing(null);
              days.reload();
              setNotice("Changes saved.");
            }}
          />
        </Modal>
      )}
    </>
  );
}
