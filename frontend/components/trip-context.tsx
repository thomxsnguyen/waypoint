"use client";
import { createContext, useContext } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { json, useAPI, useResource } from "@/lib/api";
import type { Trip } from "@/lib/types";
import { ErrorMessage, Modal } from "./ui";
import { AssistantEntry } from "./assistant-entry";
import { TripShare } from "./trip-share";
import { useTripLive } from "@/lib/trip-live";
import { TripForm } from "./trip-form";
const Context = createContext<{
  trip: Trip;
  revision: number;
  dayMenu: HTMLDivElement | null;
  reload: () => void;
} | null>(null);
export function useTrip() {
  const value = useContext(Context);
  if (!value) throw new Error("Trip required");
  return value;
}
export function TripLayout({ children }: { children: ReactNode }) {
  const { tripId } = useParams<{ tripId: string }>();
  const {
    data: resource,
    error,
    loading,
    reload,
  } = useResource<Trip>(`/api/v1/trips/${tripId}`);
  const revoked = useTripLive(resource, reload);
  const trip = revoked ? null : resource;
  const owner = trip?.role === "owner";
  const [dayMenu, setDayMenu] = useState<HTMLDivElement | null>(null);
  const [revision, setRevision] = useState(0);
  const [edit, setEdit] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [remove, setRemove] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const api = useAPI();
  const router = useRouter();
  const pathname = usePathname();
  const privatePage = /^\/trips\/[^/]+\/(organizer|jobs|bookings)(?:\/|$)/.test(
    pathname,
  );
  async function deleteTrip() {
    setDeleting(true);
    try {
      await api(`/api/v1/trips/${tripId}`, json("DELETE"));
      router.push("/trips");
    } catch (e) {
      setDeleteError((e as Error).message);
      setDeleting(false);
    }
  }
  return (
    <main className="container trip-shell">
      <div className="trip-toolbar">
        <Link className="back-link" href="/trips">
          ← All trips
        </Link>
        {trip && owner && <TripShare trip={trip} />}
        {trip && !owner && (
          <span className="trip-access">
            {trip.role === "editor" ? "Can edit" : "View only"}
          </span>
        )}
      </div>
      {revoked ? (
        <section className="empty panel">
          <h1>Trip unavailable</h1>
          <p>This trip was removed or you no longer have access.</p>
          <Link className="button" href="/trips">
            My trips
          </Link>
        </section>
      ) : (
        <ErrorMessage message={error} retry={reload} />
      )}
      {loading ? (
        <p role="status">Loading trip…</p>
      ) : (
        trip && (
          <Context.Provider
            value={{
              trip,
              reload,
              revision: revision + (trip.live_revision ?? 0),
              dayMenu,
            }}
          >
            <div className="trip-workspace" data-collapsed={!sidebarOpen}>
              <div className="rail-anchor">
                <button
                  type="button"
                  className="sidebar-toggle"
                  aria-controls="trip-sidebar"
                  aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
                  aria-expanded={sidebarOpen}
                  onClick={() => setSidebarOpen((open) => !open)}
                />
                <div className="rail-frame" inert={!sidebarOpen}>
                  <aside id="trip-sidebar" className="trip-rail">
                    <div className="trip-heading">
                      <h1>{trip.name}</h1>
                    </div>
                    <nav className="trip-sidebar" aria-label="Trip sections">
                      {[
                        ["", "Overview"],
                        ["/itinerary", "Trip planner"],
                        ...(owner ? [["/organizer", "Organizer"]] : []),
                      ].map(([suffix, label]) => (
                        <Link
                          key={suffix}
                          href={`/trips/${tripId}${suffix}`}
                          aria-current={
                            pathname === `/trips/${tripId}${suffix}`
                              ? "page"
                              : undefined
                          }
                        >
                          {label}
                        </Link>
                      ))}
                    </nav>
                    <div ref={setDayMenu} />
                    {owner && (
                      <div className="actions">
                        <button
                          className="secondary small"
                          onClick={() => setEdit(true)}
                        >
                          Edit trip
                        </button>
                        <button
                          className="quiet danger small"
                          onClick={() => setRemove(true)}
                        >
                          Delete trip
                        </button>
                      </div>
                    )}
                  </aside>
                </div>
              </div>
              <div className="trip-content">
                {privatePage && !owner ? (
                  <section className="empty panel">
                    <h2>Private to the trip owner</h2>
                    <Link
                      className="text-link"
                      href={`/trips/${tripId}/itinerary`}
                    >
                      Go to the shared itinerary →
                    </Link>
                  </section>
                ) : (
                  children
                )}
              </div>
            </div>
            {owner && !pathname.endsWith("/itinerary") && (
              <AssistantEntry
                key={trip.id}
                trip={trip}
                refresh={() => setRevision((r) => r + 1)}
              />
            )}
            {owner && edit && (
              <Modal title="Edit trip" onClose={() => setEdit(false)}>
                <TripForm
                  trip={trip}
                  onCancel={() => setEdit(false)}
                  onSaved={() => {
                    setEdit(false);
                    reload();
                  }}
                />
              </Modal>
            )}
            {owner && remove && (
              <Modal title="Delete this trip?" onClose={() => setRemove(false)}>
                <p>
                  This permanently removes “{trip.name}”, its saved places, and
                  its itinerary.
                </p>
                <ErrorMessage message={deleteError} />
                <div className="actions end">
                  <button
                    className="secondary"
                    onClick={() => setRemove(false)}
                    disabled={deleting}
                  >
                    Keep trip
                  </button>
                  <button
                    className="danger-fill"
                    onClick={deleteTrip}
                    disabled={deleting}
                  >
                    {deleting ? "Deleting…" : "Delete permanently"}
                  </button>
                </div>
              </Modal>
            )}
          </Context.Provider>
        )
      )}
    </main>
  );
}
