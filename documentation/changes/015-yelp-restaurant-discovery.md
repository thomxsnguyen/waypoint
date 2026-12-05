# Yelp restaurant search in Discover & save

**Status** — Proposed.

## Traveler experience

Add a **Restaurants** option beside **Places** in the existing **Discover & save** search. Both options use the same search box and the trip’s destination. For a Tokyo trip, choosing Restaurants and entering “ramen” searches Yelp for restaurants near Tokyo. Switching back to Places restores Google Places search. Keep the traveler on the Discover screen throughout.

Show each restaurant’s name, address, and a link to its Yelp listing. Display rating and review count together when available, following Yelp’s attribution requirements. **Save to trip** adds the restaurant to the existing Saved places list, where the traveler can add notes and later select it for an itinerary activity.

## Engineering scope

- Pass the private `YELP_API_KEY` to the Go API container. After checking trip ownership, the API reads the destination from the trip and calls Yelp Business Search with the search term and restaurant category. Enable the Restaurants option when Yelp is configured. [Business Search](https://docs.developer.yelp.com/reference/v3_business_search) · [Authentication](https://docs.developer.yelp.com/docs/places-authentication)
- Extend saved places to identify both the provider and its business ID. Treat existing records as Google places. Saving the same Yelp restaurant twice should return the existing trip entry and preserve its notes. Keep Yelp attribution on Yelp results. [Display requirements](https://docs.developer.yelp.com/docs/display-requirements) · [Storage guidance](https://docs.developer.yelp.com/docs/places-faq)
- Support manual scheduling for saved Yelp restaurants. The routing adapter currently expects Google place IDs. Until a supported routing location is available, explain the limitation when previewing a day that includes a Yelp stop.
- Reuse the existing search debounce and cancel obsolete requests when the traveler changes query or search mode. Distinguish an empty result from a provider outage or rate limit, and keep saved places accessible in either case.

## Acceptance checks

1. From a Tokyo trip, search for “ramen” in Restaurants. Verify that the Go API receives the authenticated request and the Yelp fixture receives Tokyo as the location. Switching to Places during a pending request must keep late Yelp results out of the Google list.
2. Save a Yelp result, add a note, reload, and add the restaurant to an itinerary day. Repeat the save and verify that the note and single saved entry survive.
3. Verify existing Google stops still support route previews. Exercise an itinerary with a Yelp stop and confirm the routing limitation is actionable.
4. Cover missing credentials, zero results, rate limiting, and access from a second user. Use fixtures in CI and record a live API check when Yelp credentials are available.
