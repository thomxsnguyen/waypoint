import { useEffect, useState, type RefObject } from "react";
import type { MapActivity } from "./day-map";
import { durationLabel } from "@/lib/dates";

const modes = { DRIVING: "Drive", WALKING: "Walk", BICYCLING: "Cycle" };
type Mode = keyof typeof modes;
type MapRef = RefObject<google.maps.Map | null>;

function coordinates(stop: MapActivity) {
  return { lat: stop.lat, lng: stop.lng };
}

function RouteEstimate({
  map,
  from,
  to,
  mode,
}: {
  map: MapRef;
  from: MapActivity;
  to: MapActivity;
  mode: Mode;
}) {
  const [status, setStatus] = useState("Finding a route…");
  useEffect(() => {
    let active = true;
    let lines: google.maps.Polyline[] = [];
    async function load() {
      const { Route } = await google.maps.importLibrary("routes");
      if (!active) return;
      const { routes } = await Route.computeRoutes({
        origin: coordinates(from),
        destination: coordinates(to),
        travelMode: mode,
        fields: ["durationMillis", "distanceMeters", "path"],
      });
      if (!active || !map.current) return;
      const route = routes?.[0];
      if (route?.durationMillis == null || route.distanceMeters == null) {
        setStatus("No route found for this travel mode.");
        return;
      }
      const minutes = Math.ceil(route.durationMillis / 60000);
      const miles = (route.distanceMeters / 1609.344).toFixed(1);
      lines = route.createPolylines();
      for (const line of lines) line.setMap(map.current);
      if (route.path?.length) {
        const bounds = new google.maps.LatLngBounds();
        for (const point of route.path) bounds.extend(point);
        map.current.fitBounds(bounds, 50);
      }
      setStatus(`About ${durationLabel(minutes)} · ${miles} mi`);
    }
    load().catch(() => {
      if (active)
        setStatus("Estimate unavailable. Check directions in Google Maps.");
    });
    return () => {
      active = false;
      for (const line of lines) line.setMap(null);
    };
  }, [map, from, to, mode]);
  return <span role="status">{status}</span>;
}

export function TravelLeg({
  stops,
  map,
  ready,
}: {
  stops: MapActivity[];
  map: MapRef;
  ready: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("DRIVING");
  useEffect(() => {
    if (!open || !ready) return;
    const current = map.current;
    return () => {
      const bounds = new google.maps.LatLngBounds();
      for (const stop of stops) bounds.extend(coordinates(stop));
      current?.fitBounds(bounds, 60);
    };
  }, [open, ready, map, stops]);
  const from = stops[index];
  const to = stops[index + 1];
  const params = new URLSearchParams({
    api: "1",
    origin: `${from.lat},${from.lng}`,
    destination: `${to.lat},${to.lng}`,
    travelmode: mode.toLowerCase(),
  });
  return (
    <details
      className="travel-leg"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Travel between stops</summary>
      {open && (
        <>
          <select
            aria-label="Travel between mapped stops"
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {stops.slice(1).map((stop, i) => (
              <option key={stop.activityId} value={i}>
                {stops[i].position + 1}. {stops[i].name} → {stop.position + 1}.{" "}
                {stop.name}
              </option>
            ))}
          </select>
          <div className="travel-modes">
            {Object.entries(modes).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value as Mode)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="travel-estimate">
            {ready && (
              <RouteEstimate
                key={params.toString()}
                map={map}
                from={from}
                to={to}
                mode={mode}
              />
            )}
            <a
              className="text-link"
              href={`https://www.google.com/maps/dir/?${params}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Directions ↗
            </a>
          </div>
        </>
      )}
    </details>
  );
}
