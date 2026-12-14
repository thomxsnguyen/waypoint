import { travelCities } from "./travel-cities";

// Compare the haversine of each distance to avoid computing the full arc
// for every city. Beyond 30 km a city is too far to suggest confidently.
async function nearbyCity({ latitude, longitude }: GeolocationCoordinates) {
  const places = await travelCities();
  const rad = Math.PI / 180;
  const cos = Math.cos(latitude * rad);
  let best = Math.sin(30 / (2 * 6371)) ** 2;
  let city = "";
  for (const [name, , , lat, lon] of places) {
    const distance =
      Math.sin(((latitude - lat) * rad) / 2) ** 2 +
      cos * Math.cos(lat * rad) * Math.sin(((longitude - lon) * rad) / 2) ** 2;
    if (distance < best) {
      best = distance;
      city = name;
    }
  }
  return city;
}

export type LocationResult =
  { status: "found"; city: string } | { status: "error"; message: string };

// Only a city name leaves this lookup. Never include the coordinates in
// planner messages, storage or error reports.
export async function currentCity(): Promise<LocationResult> {
  if (!window.isSecureContext || !navigator.geolocation) {
    return {
      status: "error",
      message: "Location is unavailable on this page. You can type your city.",
    };
  }
  try {
    const { coords } = await new Promise<GeolocationPosition>(
      (resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 12000,
        }),
    );
    const city = coords.accuracy <= 30000 ? await nearbyCity(coords) : "";
    if (city) return { status: "found", city };
    return {
      status: "error",
      message:
        "We couldn’t match your location to a nearby city. Type a city or try again.",
    };
  } catch (error) {
    const code =
      error instanceof Object && "code" in error ? error.code : undefined;
    const message =
      code === 1
        ? "Location is blocked. Allow it in your browser settings and reload, or type your city."
        : code === 3
          ? "Finding your location took too long. Type a city or try again."
          : "We couldn’t find your location. Type a city or try again.";
    return { status: "error", message };
  }
}
