# V3 travel management

Keep the existing Go API, PostgreSQL and Next.js client. Implement the six roadmap items within the existing trip ownership boundary.

1. Add versioned trip organizer storage with optimistic concurrency and validation.
2. Expose budget, categorized expenses, reservations, packing and additional destinations in the trip workspace. Use saved destinations for discovery.
3. Export the ordered itinerary and provide opt-in travel suggestions with a configured model.
4. Verify ownership, persistence, conflicts and normal browser workflows. Record results here.

Use one budget currency per trip. Reservations are organizer records. Multi-city discovery uses the trip's existing itinerary and time zone.

Organizer API and migration implemented. Reads and versioned replacements are owner-scoped. Go unit suite passed; database-backed coverage follows below.

Trip organizer UI and destination-aware discovery implemented. Expenses and budget use USD cents. TypeScript passed.

Itinerary export is available from the itinerary view. The print layout includes every day, activity times, durations, notes and available place attribution. Browser print supports saving a PDF. TypeScript passed.

Optional AI suggestions use a server-configured Ollama model and send only the destination on explicit request. The UI is hidden when the provider is unconfigured. The export nullability issue found during typechecking was corrected; typecheck now passes.

December 1 verification passed: Go race suite against isolated PostgreSQL, go vet, frontend typecheck, ESLint, production build and production test-login isolation. All four Chromium journeys passed, including packing state after reload, categorized expenditure, reservations, second-city search and print media for a populated itinerary. API coverage includes owner isolation, stale writes and a model contract test with a local HTTP fixture. A live Ollama model was not configured.
