"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const Departure = createContext("");
export const useDepartureCity = () => useContext(Departure);
let lookup: Promise<string> | undefined;

async function locate() {
  try {
    const cached = sessionStorage.getItem("waypoint.departure");
    if (cached !== null) return cached;
    if (!navigator.geolocation || !window.isSecureContext) return "";
    sessionStorage.setItem("waypoint.departure", "");
    const position = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 300000,
      }),
    );
    const { latitude, longitude, accuracy } = position.coords;
    if (accuracy > 30000) return "";
    const response = await fetch("/travel/cities.json");
    if (!response.ok) return "";
    const places: [string, string, string, number, number][] =
      await response.json();
    let best = (30 / 6371 / 2) ** 2,
      city = "";
    const rad = Math.PI / 180;
    for (const [name, , , lat, lon] of places) {
      const distance =
        Math.sin(((latitude - lat) * rad) / 2) ** 2 +
        Math.cos(latitude * rad) *
          Math.cos(lat * rad) *
          Math.sin(((longitude - lon) * rad) / 2) ** 2;
      if (distance < best) {
        best = distance;
        city = name;
      }
    }
    sessionStorage.setItem("waypoint.departure", city);
    return city;
  } catch {
    return "";
  }
}
export function DepartureLocation({ children }: { children: ReactNode }) {
  const [city, setCity] = useState("");
  useEffect(() => {
    let active = true;
    lookup ??= locate();
    lookup.then((value) => {
      if (active) setCity(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return <Departure.Provider value={city}>{children}</Departure.Provider>;
}
