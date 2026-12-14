export type City = [
  name: string,
  country: string,
  zone: string,
  lat: number,
  lon: number,
];

let loading: Promise<City[]> | undefined;
export function travelCities() {
  loading ??= fetch("/travel/cities.json")
    .then(async (response) => {
      if (!response.ok) throw new Error("City list unavailable");
      return (await response.json()) as City[];
    })
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}
