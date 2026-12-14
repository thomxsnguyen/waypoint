import { useEffect, useState, type RefObject } from "react";
import { durationLabel } from "@/lib/dates";
import { kilometers } from "@/lib/distance";
import type { MapActivity } from "./day-map";

type Point = google.maps.LatLngLiteral;
type Leg = { path: Point[]; minutes: number; approximate: boolean };

function point({ lat, lng }: Point) {
  return { lat, lng };
}

async function getLegs(stops: MapActivity[]): Promise<Leg[]> {
  try {
    const { Route } = await google.maps.importLibrary("routes");
    const { routes } = await Route.computeRoutes({
      origin: point(stops[0]),
      destination: point(stops[stops.length - 1]),
      intermediates: stops
        .slice(1, -1)
        .map((stop) => ({ location: point(stop) })),
      travelMode: "DRIVING",
      fields: ["legs.path", "legs.durationMillis"],
    });
    const legs = routes?.[0]?.legs;
    if (!legs || legs.length !== stops.length - 1)
      throw new Error("Incomplete route");
    return legs.map((leg) => {
      if (leg.durationMillis == null || !leg.path?.length)
        throw new Error("Incomplete leg");
      return {
        path: leg.path.map(point),
        minutes: Math.ceil(leg.durationMillis / 60000),
        approximate: false,
      };
    });
  } catch {
    return stops.slice(1).map((stop, i) => ({
      path: [point(stops[i]), point(stop)],
      minutes: Math.ceil((kilometers(stops[i], stop) * 60) / 30),
      approximate: true,
    }));
  }
}

function midpoint(path: Point[]) {
  const lengths = path.slice(1).map((p, i) => kilometers(path[i], p));
  let remaining = lengths.reduce((sum, d) => sum + d, 0) / 2;
  for (const [i, d] of lengths.entries()) {
    if (d && remaining <= d) {
      const a = path[i],
        b = path[i + 1];
      const fraction = remaining / d;
      const delta = ((b.lng - a.lng + 540) % 360) - 180;
      return {
        lat: a.lat + (b.lat - a.lat) * fraction,
        lng: a.lng + delta * fraction,
      };
    }
    remaining -= d;
  }
  return path[0];
}

export function DayRoute({
  stops,
  map,
}: {
  stops: MapActivity[];
  map: RefObject<google.maps.Map | null>;
}) {
  const [show, setShow] = useState(false);
  const [hint, setHint] = useState("");
  useEffect(() => {
    const current = map.current;
    if (!show || !current) return;
    let active = true;
    const lines: google.maps.Polyline[] = [];
    const labels: google.maps.marker.AdvancedMarkerElement[] = [];
    async function draw(target: google.maps.Map) {
      const bounds = new google.maps.LatLngBounds();
      let approximate = false;
      // Keep each request within the 25 intermediate stop limit.
      for (let offset = 0; offset < stops.length - 1; offset += 26) {
        const legs = await getLegs(stops.slice(offset, offset + 27));
        if (!active) return;
        for (const [i, leg] of legs.entries()) {
          approximate ||= leg.approximate;
          for (const p of leg.path) bounds.extend(p);
          const line = new google.maps.Polyline({
            map: target,
            path: leg.path,
            strokeColor: "#215840",
            strokeWeight: 4,
            strokeOpacity: leg.approximate ? 0.55 : 0.9,
            icons: [
              {
                icon: {
                  path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                  scale: 3,
                  fillOpacity: 1,
                  strokeWeight: 1,
                },
                offset: "72%",
              },
            ],
          });
          lines.push(line);
          const label = document.createElement("span");
          label.className = "route-time";
          label.textContent =
            (leg.approximate ? "≈ " : "") + durationLabel(leg.minutes);
          const from = stops[offset + i],
            to = stops[offset + i + 1];
          labels.push(
            new google.maps.marker.AdvancedMarkerElement({
              map: target,
              position: midpoint(leg.path),
              content: label,
              title: `${from.name} → ${to.name}: ${label.textContent}`,
            }),
          );
        }
      }
      target.fitBounds(bounds, 60);
      setHint(
        approximate
          ? "≈ Straight-line estimates at 30 km/h. Actual driving times may vary."
          : "Estimated driving times",
      );
    }
    draw(current).catch(() => {
      if (active) setHint("Couldn’t display this route. Please try again.");
    });
    return () => {
      active = false;
      for (const line of lines) line.setMap(null);
      for (const marker of labels) marker.map = null;
    };
  }, [map, show, stops]);
  return (
    <>
      <button
        className="day-route"
        aria-pressed={show}
        onClick={() => {
          setHint("");
          setShow(!show);
        }}
      >
        {show ? "Hide route" : "Start destination"}
      </button>
      {show && (
        <p className="route-hint" role="status">
          {hint || "Mapping your stops…"}
        </p>
      )}
    </>
  );
}
