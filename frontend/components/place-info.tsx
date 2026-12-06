import type { Place } from "@/lib/types";
export function GoogleAttribution() {
  return (
    <p className="attribution">
      Place information from{" "}
      <span aria-label="Google Maps" className="google-maps">
        Google Maps
      </span>
    </p>
  );
}
function safeURL(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}
export function PlaceInfo({
  place,
  destination,
  collapsible = false,
}: {
  place: Place;
  destination: string;
  collapsible?: boolean;
}) {
  const search = new URLSearchParams({
    find_desc: place.name,
    find_loc: place.address?.trim() || destination,
  });
  const links = (
    <div className="actions">
      {safeURL(place.external_url) && (
        <a
          className="text-link small"
          href={safeURL(place.external_url)}
          target="_blank"
          rel="noopener noreferrer"
        >
          View on Google Maps ↗
        </a>
      )}
      <a
        className="text-link small"
        href={`https://www.yelp.com/search?${search}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Find ${place.name} on Yelp`}
      >
        Find on Yelp ↗
      </a>
    </div>
  );
  return (
    <>
      {!collapsible && <p className="muted">{place.address}</p>}
      {place.rating != null && (
        <p className="small">
          <strong>{place.rating.toFixed(1)} ★</strong> on Google Maps
          {place.user_rating_count != null &&
            ` · ${place.user_rating_count.toLocaleString("en-US")} ${place.user_rating_count === 1 ? "review" : "reviews"}`}
        </p>
      )}
      {collapsible ? (
        <details className="place-more">
          <summary>
            <span>View more</span>
            <span>View less</span>
          </summary>
          <p className="muted">{place.address}</p>
          {links}
        </details>
      ) : (
        links
      )}
      {place.attributions?.map((a, i) => (
        <p className="attribution" key={i}>
          {safeURL(a.url) ? (
            <a href={safeURL(a.url)} target="_blank" rel="noopener noreferrer">
              {a.name}
            </a>
          ) : (
            a.name
          )}
        </p>
      ))}
    </>
  );
}
