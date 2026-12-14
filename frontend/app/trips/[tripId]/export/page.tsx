"use client";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import { GoogleAttribution, PlaceInfo } from "@/components/place-info";
import { useResource } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import type { Day, SavedPlace } from "@/lib/types";

export default function ExportPage() {
  const { trip, revision } = useTrip();
  const days = useResource<Day[]>(`/api/v1/trips/${trip.id}/days`, String(revision));
  const places = useResource<SavedPlace[]>(`/api/v1/trips/${trip.id}/places`, String(trip.places_revision));
  const byId = new Map(places.data?.map((p) => [p.id, p]));
  const ready = days.data && places.data && !days.error && !places.error;
  return (
    <section className="itinerary-export">
      <h2>Itinerary export</h2>
      <ErrorMessage
        message={days.error || places.error}
        retry={() => {
          days.reload();
          places.reload();
        }}
      />
      {(days.loading || places.loading) && <p role="status">Preparing your printable itinerary…</p>}
      <button disabled={!ready} onClick={() => window.print()}>
        Print or save PDF
      </button>
      {ready && days.data && places.data && (
        <>
          <p>All times in {trip.timezone}</p>
          {days.data.map((day) => (
            <section key={day.id}>
              <h3>{dateLabel(day.date)}</h3>
              {!day.activities.length && <p>No activities planned.</p>}
              <ol>
                {day.activities.map((a) => {
                  const place = byId.get(a.saved_place_id);
                  return (
                    <li key={a.id}>
                      <strong>
                        {a.name || place?.details?.name || (a.saved_place_id ? "Saved place (details unavailable)" : "Untitled activity")}
                      </strong>
                      <p>
                        {a.start_time ?? "Flexible start"} ·{" "}
                        {a.duration_minutes} minutes
                      </p>
                      {a.notes && <p>{a.notes}</p>}
                      {place?.details && <PlaceInfo destination={trip.destination} place={place.details} />}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {places.data.length > 0 && <GoogleAttribution />}
        </>
      )}
    </section>
  );
}
