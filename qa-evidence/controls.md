# Route and control census

Baseline b2af20a. Rows are implementation templates, including conditional and reused controls. Dynamic menu items and states are grouped by traveler goal in the matrices. A component present on disk can be unreachable.

## Pages

- `/` → `frontend/app/page.tsx`
- `/plan` → `frontend/app/plan/page.tsx`
- `/privacy` → `frontend/app/privacy/page.tsx`
- `/terms` → `frontend/app/terms/page.tsx`
- `/trips/[tripId]/bookings/[bookingId]` → `frontend/app/trips/[tripId]/bookings/[bookingId]/page.tsx`
- `/trips/[tripId]/export` → `frontend/app/trips/[tripId]/export/page.tsx`
- `/trips/[tripId]/itinerary` → `frontend/app/trips/[tripId]/itinerary/page.tsx`
- `/trips/[tripId]/jobs` → `frontend/app/trips/[tripId]/jobs/page.tsx`
- `/trips/[tripId]/organizer` → `frontend/app/trips/[tripId]/organizer/page.tsx`
- `/trips/[tripId]` → `frontend/app/trips/[tripId]/page.tsx`
- `/trips/[tripId]/places` → `frontend/app/trips/[tripId]/places/page.tsx`
- `/trips/explore` → `frontend/app/trips/explore/page.tsx`
- `/trips` → `frontend/app/trips/page.tsx`
- `/trips/plan` → `frontend/app/trips/plan/page.tsx`
- `/trips/saved` → `frontend/app/trips/saved/page.tsx`

## Interactive and status templates

| Source | Element | Label, binding or excerpt |
|---|---|---|
|app/page.tsx:10|nav|`Sample itinerary My trips ↗`|
|app/page.tsx:13|a|`Sample itinerary`|
|app/page.tsx:14|Link|`My trips ↗`|
|app/page.tsx:28|Link|`Start planning ↗`|
|app/plan/page.tsx:241|nav|`My trips ↗`|
|app/plan/page.tsx:243|Link|`My trips ↗`|
|app/plan/page.tsx:255|div|`{!busy && ( {correction ? ( {correction.choices.length === 1 ? ( Did you mean{" "} {correction.choices[0`|
|app/plan/page.tsx:281|button|`{correction.choices.length === 1 ? "Use " : ""} {suggestion}`|
|app/plan/page.tsx:292|button|`Keep “ {correction.original} ”`|
|app/plan/page.tsx:307|p|`role="status" Preparing your next question`|
|app/plan/page.tsx:317|p|`role="alert" {error}`|
|app/plan/page.tsx:320|details|`Travel preferences (optional) Budget, interests, pace, transportation, must-see stops or reservations se`|
|app/plan/page.tsx:321|summary|`Travel preferences (optional)`|
|app/plan/page.tsx:325|textarea|`maxLength={600} rows={3} value={preferences} onChange={(e) => setPreferences(e.target.value)}`|
|app/plan/page.tsx:333|button|`Plan My Trip ↗`|
|app/plan/page.tsx:340|button|`{location?.status === "finding" ? "Finding your city…" : location?.status === "error" ? "Try again" : lo`|
|app/plan/page.tsx:375|p|`role="status" {location?.status === "error" ? location.message : location?.status === "found" ? 'Nearby c`|
|app/plan/page.tsx:384|form|`{ clearLocation(); setCorrection(undefined); setDraft(e.target.value); }} onKeyDown={(e) => { if ( e.key`|
|app/plan/page.tsx:385|textarea|`aria-label="Message Waypoint" placeholder={ turns.length === 1 ? "Kyoto for a week with my partner…" : "Y`|
|app/plan/page.tsx:414|button|`aria-label="Send message" Send ↑`|
|app/privacy/page.tsx:16|a|`Clerk Privacy Policy`|
|app/privacy/page.tsx:24|a|`Google Privacy Policy`|
|app/privacy/page.tsx:29|a|`GeoNames`|
|app/privacy/page.tsx:30|a|`CC BY 4.0`|
|app/sample-itinerary.tsx:53|button|`{v}`|
|app/sample-itinerary.tsx:63|input|`type="checkbox" checked={delay} onChange={(e) => setDelay(e.target.checked)}`|
|app/sample-itinerary.tsx:71|button|`{time} {stops[id].name} {stops[id].minutes} min`|
|app/sample-itinerary.tsx:82|p|`Estimated walking · {walk} minutes`|
|app/sample-itinerary.tsx:114|g|`role="button" aria-label={'Stop ${i + 1} {i + 1}`|
|app/terms/page.tsx:18|a|`Google Maps / Google Earth Additional Terms of Service`|
|app/terms/page.tsx:22|a|`Google Terms of Service`|
|app/terms/page.tsx:32|Link|`Privacy policy →`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:57|button|`aria-label="Copy code" title="Copy code" className={styles.copy} aria-label="Copy code" title="Copy code"`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:72|small|`role="status" {status}`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:196|Link|`Your bookings`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:199|p|`role="status" Loading booking…`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:200|ErrorMessage|`message={error} retry={reload}`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:202|p|`role="status" This booking is no longer available.`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:272|a|`{official ? "Open reservation" : "Open Airbnb Trips"} {" "}`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:284|a|`Find in Gmail`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:298|button|`title="Refresh from Gmail" aria-label="Refresh from Gmail" className={styles.refresh} disabled={!ready //`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:312|Link|`Manage reservations`|
|app/trips/[tripId]/bookings/[bookingId]/page.tsx:317|div|`role="status" {working ? "Checking Gmail…" : notice}`|
|app/trips/[tripId]/export/page.tsx:18|ErrorMessage|`message={days.error // places.error} retry={() => { days.reload(); places.reload(); }}`|
|app/trips/[tripId]/export/page.tsx:25|p|`role="status" Preparing your printable itinerary…`|
|app/trips/[tripId]/export/page.tsx:26|button|`Print or save PDF`|
|app/trips/[tripId]/itinerary/page.tsx:118|Link|`Export itinerary`|
|app/trips/[tripId]/itinerary/page.tsx:123|ErrorMessage|`message={error // days.error // places.error} retry={() => { days.reload(); places.reload(); }}`|
|app/trips/[tripId]/itinerary/page.tsx:136|button|`Day {i + 1} · {" "} {dateLabel(d.date, { month: "short", day: "numeric" })}`|
|app/trips/[tripId]/itinerary/page.tsx:158|p|`role="status" Loading itinerary…`|
|app/trips/[tripId]/itinerary/page.tsx:163|button|`{mapOpen ? "Hide map" : "Show map"}`|
|app/trips/[tripId]/itinerary/page.tsx:190|button|`＋ Add activity`|
|app/trips/[tripId]/itinerary/page.tsx:198|p|`role="status" {busy ? "Saving…" : notice}`|
|app/trips/[tripId]/itinerary/page.tsx:209|Link|`Discover places →`|
|app/trips/[tripId]/itinerary/page.tsx:252|button|`{activity.name // p?.details?.name // (activity.saved_place_id ? "Saved place (details unavailable)" : "`|
|app/trips/[tripId]/itinerary/page.tsx:300|button|`Edit`|
|app/trips/[tripId]/itinerary/page.tsx:306|button|`Remove`|
|app/trips/[tripId]/itinerary/page.tsx:320|button|`aria-label={'Move activity ${i + 1} ↑`|
|app/trips/[tripId]/itinerary/page.tsx:328|button|`aria-label={'Move activity ${i + 1} ↓`|
|app/trips/[tripId]/itinerary/page.tsx:376|Modal|`title={editing === "new" ? "Add to your day" : "Edit activity"} { setEditing(null); days.reload(); setNot`|
|app/trips/[tripId]/organizer/page.tsx:40|input|`aria-label={label} name={label} aria-label={label} name={label} type={type} maxLength={200} required={!op`|
|app/trips/[tripId]/organizer/page.tsx:65|form|`{children} {action}`|
|app/trips/[tripId]/organizer/page.tsx:67|button|`{action}`|
|app/trips/[tripId]/organizer/page.tsx:83|input|`name="amount" type="number" name="amount" min={min} defaultValue={initial} max="999999999.99" step="0.01"`|
|app/trips/[tripId]/organizer/page.tsx:106|select|`aria-label="Switch trip" {trip.name} {others.map((t) => ( {t.name} · {dateLabel(t.start_date)} ))} All tr`|
|app/trips/[tripId]/organizer/page.tsx:117|option|`{trip.name}`|
|app/trips/[tripId]/organizer/page.tsx:119|option|`{t.name} · {dateLabel(t.start_date)}`|
|app/trips/[tripId]/organizer/page.tsx:123|option|`All trips…`|
|app/trips/[tripId]/organizer/page.tsx:161|Remove|`what={booking.name} onClick={remove}`|
|app/trips/[tripId]/organizer/page.tsx:191|Link|`View details`|
|app/trips/[tripId]/organizer/page.tsx:206|button|`aria-label={'Remove ${what} title={'Remove ${what} type="button" className={styles.remove} aria-label={'R`|
|app/trips/[tripId]/organizer/page.tsx:235|ErrorMessage|`message={resource.error} retry={resource.reload}`|
|app/trips/[tripId]/organizer/page.tsx:285|ErrorMessage|`message={error // resource.error}`|
|app/trips/[tripId]/organizer/page.tsx:293|button|`Add reservation`|
|app/trips/[tripId]/organizer/page.tsx:321|Link|`Import from Gmail`|
|app/trips/[tripId]/organizer/page.tsx:331|button|`{editingBudget ? "Cancel" : "Edit budget"}`|
|app/trips/[tripId]/organizer/page.tsx:358|p|`role="status" {spent > o.budget ? 'Over budget by ${money(spent - o.budget)}' : 'Remaining ${money(o.budg`|
|app/trips/[tripId]/organizer/page.tsx:389|button|`Add expense`|
|app/trips/[tripId]/organizer/page.tsx:409|Remove|`what={e.name} onClick={() => save({ expenses: o.expenses.filter((_, j) => j !== i), }) }`|
|app/trips/[tripId]/organizer/page.tsx:420|details|`Spending by category {Array.from(totals, ([category, total]) => ( {category} {money(total)} ))}`|
|app/trips/[tripId]/organizer/page.tsx:421|summary|`Spending by category`|
|app/trips/[tripId]/organizer/page.tsx:437|Modal|`title={entry === "expense" ? "Add expense" : "Add reservation"} {trip.name} {entry === "reservation" ? (`|
|app/trips/[tripId]/organizer/page.tsx:445|ErrorMessage|`message={error}`|
|app/trips/[tripId]/organizer/page.tsx:469|select|`name="kind" {kinds.map((k) => ( {k} ))}`|
|app/trips/[tripId]/organizer/page.tsx:471|option|`{k}`|
|app/trips/[tripId]/organizer/page.tsx:537|button|`{busy ? "Generating…" : "Suggest activities"}`|
|app/trips/[tripId]/organizer/page.tsx:540|ErrorMessage|`message={error}`|
|app/trips/[tripId]/page.tsx:47|Link|`Find your next stop ↗`|
|app/trips/[tripId]/page.tsx:60|ErrorMessage|`message={days.error // places.error} retry={() => { days.reload(); places.reload(); }}`|
|app/trips/[tripId]/page.tsx:73|Link|`Open itinerary →`|
|app/trips/[tripId]/page.tsx:82|Link|`{String(i + 1).padStart(2, "0")} {dateLabel(day.date, { weekday: "long", month: "short", day: "numeric",`|
|app/trips/page.tsx:38|Link|`＋ New trip`|
|app/trips/page.tsx:42|div|`role="search" setQuery(e.target.value)} /> { setOffset(0); setStatus(e.target.value); }} > {["All trips",`|
|app/trips/page.tsx:48|input|`aria-label="Find a trip" placeholder="Search by trip or destination" type="search" aria-label="Find a tri`|
|app/trips/page.tsx:62|select|`aria-label="Travel dates" {["All trips", "Draft", "Upcoming", "In progress", "Past"].map( (item) => ( {it`|
|app/trips/page.tsx:72|option|`{item}`|
|app/trips/page.tsx:78|ErrorMessage|`message={error} retry={reload}`|
|app/trips/page.tsx:80|p|`role="status" Loading your trips…`|
|app/trips/page.tsx:91|Link|`Plan your first trip`|
|app/trips/page.tsx:98|p|`role="status" No matching trips. Try another destination or adjust your filter.`|
|app/trips/page.tsx:104|Link|`{trip.destination} {tripStatus( trip.start_date, trip.end_date, trip.timezone, )} {trip.name} {dateLabel`|
|app/trips/page.tsx:152|button|`Previous`|
|app/trips/page.tsx:159|button|`Next`|
|app/trips/plan/page.tsx:106|p|`role="alert" {error}`|
|app/trips/plan/page.tsx:108|button|`Try again`|
|app/trips/plan/page.tsx:117|Link|`{tripId ? "View your trip" : "Return to planner"}`|
|app/trips/plan/page.tsx:124|div|`role="progressbar" aria-label="Days planned" className={styles.track} role="progressbar" aria-label="Days`|
|app/trips/plan/page.tsx:140|div|`role="status" {done ? ( "Opening your itinerary…" ) : progress ? ( Planning day {progress.day} of {progre`|
|components/activity-form.tsx:75|form|`Name the activity p.id === (activity?.saved_place_id // initialPlaceId), )?.details?.name // "e.g. Lunch`|
|components/activity-form.tsx:80|ErrorMessage|`message={error}`|
|components/activity-form.tsx:83|input|`name="name" placeholder={ places.find( (p) => p.id === (activity?.saved_place_id // initialPlaceId), )?.d`|
|components/activity-form.tsx:95|details|`Link a saved place No place linked {places.map((p, i) => ( {p.details?.name // 'Saved place ${i + 1} (de`|
|components/activity-form.tsx:96|summary|`Link a saved place`|
|components/activity-form.tsx:97|select|`aria-label="Saved place" name="saved_place_id" No place linked {places.map((p, i) => ( {p.details?.name /`|
|components/activity-form.tsx:102|option|`No place linked`|
|components/activity-form.tsx:104|option|`{p.details?.name // 'Saved place ${i + 1} (details unavailable)'}`|
|components/activity-form.tsx:115|select|`aria-label="Itinerary day" name="day_id" {days.map((d, i) => ( Day {i + 1} · {d.date} ))}`|
|components/activity-form.tsx:117|option|`Day {i + 1} · {d.date}`|
|components/activity-form.tsx:127|input|`name="start_time" name="start_time" type="time" defaultValue={activity?.start_time // ""}`|
|components/activity-form.tsx:135|input|`name="duration_minutes" placeholder="60 min by default" name="duration_minutes" type="number" min={1} max`|
|components/activity-form.tsx:147|textarea|`name="notes" placeholder="Add a reminder…" name="notes" rows={2} maxLength={5000} defaultValue={activity?`|
|components/activity-form.tsx:155|button|`{busy ? "Saving…" : activity ? "Save activity" : "Add activity"}`|
|components/assistant-entry.tsx:198|button|`Ask Waypoint`|
|components/assistant-entry.tsx:206|section|`aria-label="Waypoint help" setOpen(false)} /> {!history.length && ( Where to next? {trips ? "Describe a n`|
|components/assistant-entry.tsx:214|div|`role="log" {!history.length && ( Where to next? {trips ? "Describe a new trip or choose one below." : "As`|
|components/assistant-entry.tsx:231|p|`role={i % 2 === 0 ? "You" : "Waypoint"} {line}`|
|components/assistant-entry.tsx:236|button|`{pending ? "Create trip and plan" : "Continue planning"}`|
|components/assistant-entry.tsx:242|Link|`Open {created.name} →`|
|components/assistant-entry.tsx:260|button|`{p.saved ? "Day saved" : "Save day to itinerary"}`|
|components/assistant-entry.tsx:300|p|`role="status" Working on your request…`|
|components/assistant-entry.tsx:304|button|`{t.name}`|
|components/assistant-entry.tsx:313|Link|`Open My trips →`|
|components/assistant-entry.tsx:318|form|`setDraft(e.target.value)} placeholder="Ask about Waypoint…" />`|
|components/assistant-entry.tsx:324|input|`aria-label="Message Waypoint" placeholder="Ask about Waypoint…" aria-label="Message Waypoint" value={draf`|
|components/assistant-entry.tsx:357|button|`Close`|
|components/assistant-entry.tsx:359|p|`role="status" {days.error // places.error // (days.loading // places.loading ? "Loading your trip…" : "No`|
|components/assistant-entry.tsx:367|button|`Retry`|
|components/booking-ui.tsx:45|a|`aria-label={'Open ${location} title="Open in Google Maps" {location}`|
|components/bookings.tsx:202|button|`{open ? "Close" : "Import from Gmail"}`|
|components/bookings.tsx:238|form|`{ setStaysOnly(e.target.value === "stays"); }} > All bookings Stays { setKeyword(e.target.value); }} />`|
|components/bookings.tsx:245|select|`aria-label="Booking search" All bookings Stays`|
|components/bookings.tsx:253|option|`All bookings`|
|components/bookings.tsx:254|option|`Stays`|
|components/bookings.tsx:256|input|`aria-label="Search Gmail" placeholder="Destination, provider or booking code" type="search" aria-label="S`|
|components/bookings.tsx:271|option|`key={provider} value={provider}`|
|components/bookings.tsx:275|button|`{connected ? "Search Gmail" : "Connect Gmail"}`|
|components/bookings.tsx:285|button|`Stop search`|
|components/bookings.tsx:302|p|`role="status" {busy // notice // resource.error}`|
|components/bookings.tsx:305|form|`{pending.map((row) => { const update = (patch: Partial ) => setRows((old) => old.map((r) => r.source_has`|
|components/bookings.tsx:321|input|`type="checkbox" checked={row.selected} onChange={(e) => update({ selected: e.target.checked })}`|
|components/bookings.tsx:334|details|`Edit details Booking name update({ name: e.target.value })} /> Type update({ kind: e.target.value })} >`|
|components/bookings.tsx:335|summary|`Edit details`|
|components/bookings.tsx:339|input|`required maxLength={120} value={row.name} onChange={(e) => update({ name: e.target.value })}`|
|components/bookings.tsx:348|select|`{kinds.map((k) => ( {k} ))}`|
|components/bookings.tsx:353|option|`{k}`|
|components/bookings.tsx:359|input|`type="date" value={row.date} onChange={(e) => update({ date: e.target.value, inferred: false }) }`|
|components/bookings.tsx:369|input|`maxLength={120} value={row.reference} onChange={(e) => update({ reference: e.target.value }) }`|
|components/bookings.tsx:383|button|`Import selected ( {selected.length} )`|
|components/bookings.tsx:408|Link|`View details →`|
|components/bookings.tsx:415|Link|`Manage reservations →`|
|components/brand.tsx:5|Link|`↗ waypoint .`|
|components/chat-controls.tsx:28|button|`aria-label="Close assistant" ×`|
|components/chat-controls.tsx:41|button|`aria-label="Send" title="Send message" type="submit" className="chat-send" aria-label="Send" title="Send`|
|components/choose-trip.tsx:13|Link|`← My trips`|
|components/choose-trip.tsx:23|ErrorMessage|`message={trips.error} retry={trips.reload}`|
|components/choose-trip.tsx:24|p|`role="status" Loading trips…`|
|components/choose-trip.tsx:26|Link|`{trip.name} {trip.destination}`|
|components/choose-trip.tsx:36|Link|`Start planning`|
|components/choose-trip.tsx:42|button|`Previous`|
|components/choose-trip.tsx:45|button|`Next`|
|components/day-map.tsx:177|div|`role="alert" {error} setAttempt((n) => n + 1)} > Retry map`|
|components/day-map.tsx:179|button|`Retry map`|
|components/day-map.tsx:187|div|`role="status" Loading map…`|
|components/day-route.tsx:143|button|`{show ? "Hide route" : "Start destination"}`|
|components/day-route.tsx:154|p|`role="status" {hint // "Mapping your stops…"}`|
|components/day-scenario.tsx:72|details|`Simulate a schedule change {!stop ? ( Add a stop with a start time to try a scenario. ) : ( setNotice(""`|
|components/day-scenario.tsx:73|summary|`Simulate a schedule change`|
|components/day-scenario.tsx:81|select|`{timed.map((a) => ( {name(a)} ))}`|
|components/day-scenario.tsx:83|option|`{name(a)}`|
|components/day-scenario.tsx:91|select|`Arrive later Stay longer`|
|components/day-scenario.tsx:92|option|`Arrive later`|
|components/day-scenario.tsx:93|option|`Stay longer`|
|components/day-scenario.tsx:98|input|`type="number" min="1" max="240" value={minutes // ""} onChange={(e) => setMinutes(Number(e.target.value)`|
|components/day-scenario.tsx:107|p|`{valid ? 'Originally ${clock(original)}–${clock(original + stop.duration_minutes)}. Proposed ${clock(sta`|
|components/day-scenario.tsx:119|button|`{busy ? "Saving…" : "Apply to this activity"}`|
|components/day-scenario.tsx:127|p|`role="status" {notice}`|
|components/discover-places.tsx:148|div|`setFiltersOpen((open) => !open)} > Filters{filterCount > 0 && ' (${filterCount})'} Minimum rating setRat`|
|components/discover-places.tsx:158|button|`Filters {filterCount > 0 && ' (${filterCount})'}`|
|components/discover-places.tsx:171|select|`Any rating {[3, 4, 4.5].map((value) => ( {value}+ stars ))}`|
|components/discover-places.tsx:175|option|`Any rating`|
|components/discover-places.tsx:177|option|`{value} + stars`|
|components/discover-places.tsx:185|select|`Any number {[10, 50, 100, 500].map((value) => ( {value}+ reviews ))}`|
|components/discover-places.tsx:189|option|`Any number`|
|components/discover-places.tsx:191|option|`{value} + reviews`|
|components/discover-places.tsx:197|button|`Clear filters`|
|components/discover-places.tsx:211|div|`role="search" aria-label="Trip places" setPanel("search")} onClick={() => setPanel("search")} onKeyDown={`|
|components/discover-places.tsx:217|input|`aria-label="Search places" placeholder={'Search places in ${destination} type="search" aria-label="Search`|
|components/discover-places.tsx:239|select|`aria-label="Search destination" {destinations.map((d) => ( {d} ))}`|
|components/discover-places.tsx:249|option|`{d}`|
|components/discover-places.tsx:254|ErrorMessage|`message={error // saved.error} retry={saved.reload}`|
|components/discover-places.tsx:256|p|`role="status" {notice}`|
|components/discover-places.tsx:263|a|`Search on Yelp ↗`|
|components/discover-places.tsx:271|button|`Close results`|
|components/discover-places.tsx:280|ErrorMessage|`message={searchError}`|
|components/discover-places.tsx:282|p|`role="status" Finding places…`|
|components/discover-places.tsx:289|p|`role="status" No places match your filters. Try a lower rating or fewer reviews.`|
|components/discover-places.tsx:313|button|`{savedPlace ? "✓ Saved" : busy === place.provider_place_id ? "Saving…" : "＋ Save to trip"}`|
|components/discover-places.tsx:332|button|`Add to itinerary`|
|components/discover-places.tsx:353|button|`Close saved places`|
|components/discover-places.tsx:361|p|`role="status" Loading saved places…`|
|components/discover-places.tsx:384|button|`Schedule`|
|components/discover-places.tsx:390|button|`Edit notes`|
|components/discover-places.tsx:396|button|`Remove`|
|components/discover-places.tsx:413|Modal|`title="Schedule a saved place" { onScheduled(id); setScheduling(null); setNotice("Activity added to your`|
|components/discover-places.tsx:430|Modal|`title="Remove saved place?" Removing{" "} {removing.details?.name // "this saved place"} will also remove`|
|components/discover-places.tsx:439|ErrorMessage|`message={error}`|
|components/discover-places.tsx:441|button|`Keep place`|
|components/discover-places.tsx:448|button|`{busy ? "Removing…" : "Remove place"}`|
|components/discover-places.tsx:469|Modal|`title="Place notes" Notes {busy ? "Saving…" : "Save notes"}`|
|components/discover-places.tsx:470|form|`Notes {busy ? "Saving…" : "Save notes"}`|
|components/discover-places.tsx:471|ErrorMessage|`message={error}`|
|components/discover-places.tsx:474|textarea|`name="notes" name="notes" rows={4} maxLength={5000} defaultValue={editing.notes}`|
|components/discover-places.tsx:481|button|`{busy ? "Saving…" : "Save notes"}`|
|components/discover-places.tsx:504|ErrorMessage|`message={days.error} retry={days.reload}`|
|components/discover-places.tsx:507|p|`role="status" {days.loading ? "Loading trip days…" : "No trip days available."}`|
|components/discover-places.tsx:516|select|`{days.data.map((d) => ( {d.date} ))}`|
|components/discover-places.tsx:518|option|`{d.date}`|
|components/place-info.tsx:38|a|`View on Google Maps ↗`|
|components/place-info.tsx:47|a|`aria-label={'Find ${place.name} Find on Yelp ↗`|
|components/place-info.tsx:69|details|`View more View less {place.address} {links}`|
|components/place-info.tsx:70|summary|`View more View less`|
|components/place-info.tsx:83|a|`{a.name}`|
|components/place-thumbnail.tsx:49|a|`{author.name}`|
|components/route-preview.tsx:52|details|`Compare walking routes {!complete ? ( Add at least three stops with mapped locations to compare their or`|
|components/route-preview.tsx:53|summary|`Compare walking routes`|
|components/route-preview.tsx:66|input|`type="checkbox" disabled={i === 0 // day.activities[i].start_time !== null} checked={i === 0 // fixed.ha`|
|components/route-preview.tsx:82|button|`Compare stop orders`|
|components/route-preview.tsx:86|div|`{markers.length} stops · Current order {before.toFixed(1)} km · Proposed order {Math.min(before, after).`|
|components/route-preview.tsx:106|button|`Apply stop order`|
|components/session.tsx:21|nav|`aria-label="Main navigation" Home My Trips Explore Saved places`|
|components/session.tsx:22|Link|`Home`|
|components/session.tsx:23|Link|`My Trips`|
|components/session.tsx:24|Link|`Explore`|
|components/session.tsx:25|Link|`Saved places`|
|components/session.tsx:47|Link|`Plan a trip`|
|components/session.tsx:75|UserButton|``|
|components/session.tsx:78|p|`role="status" Loading your session…`|
|components/session.tsx:95|SignInButton|`Sign in`|
|components/session.tsx:96|button|`Sign in`|
|components/session.tsx:98|SignUpButton|`Create account`|
|components/session.tsx:99|button|`Create account`|
|components/session.tsx:109|button|`Sign in again`|
|components/session.tsx:122|Link|`Terms`|
|components/session.tsx:123|Link|`Privacy`|
|components/session.tsx:137|p|`role="status" {healthy === null ? "Connecting…" : healthy ? "● Connected to the planning API" : "○ Planni`|
|components/trip-assistant.tsx:291|button|`Ask Waypoint`|
|components/trip-assistant.tsx:301|section|`aria-label="Trip assistant" {!turns.length && ( How can I help with your day? Ask about your day or tell`|
|components/trip-assistant.tsx:322|div|`role="log" {!turns.length && ( How can I help with your day? Ask about your day or tell me what you’d lik`|
|components/trip-assistant.tsx:334|button|`{prompt} ↗`|
|components/trip-assistant.tsx:343|div|`role={t.role} {t.role} {t.preview ? ( {plan === t.preview.plan && !busy && ( Does this look right? Reply`|
|components/trip-assistant.tsx:356|button|`{plan ? plan.addition ? "Add to itinerary" : "Save day to itinerary" : "Apply change"}`|
|components/trip-assistant.tsx:365|button|`{history.undone ? "Redo timing edit" : "Undo timing edit"}`|
|components/trip-assistant.tsx:374|div|`role="status" Waypoint is working on it`|
|components/trip-assistant.tsx:380|form|`aria-label="Send a message" setDraft(e.target.value)} onKeyDown={(e) => { if ( e.key === "Enter" && !e.sh`|
|components/trip-assistant.tsx:387|textarea|`aria-label="Message Waypoint" placeholder="Message Waypoint…" aria-label="Message Waypoint" ref={input} r`|
|components/trip-context.tsx:53|Link|`← All trips`|
|components/trip-context.tsx:57|ErrorMessage|`message={error} retry={reload}`|
|components/trip-context.tsx:59|p|`role="status" Loading trip…`|
|components/trip-context.tsx:65|button|`aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} type="button" className="sidebar-toggle" aria-`|
|components/trip-context.tsx:78|nav|`aria-label="Trip sections" {[ ["", "Overview"], ["/itinerary", "Trip planner"], ["/organizer", "Organizer`|
|components/trip-context.tsx:84|Link|`{label}`|
|components/trip-context.tsx:99|button|`Edit trip`|
|components/trip-context.tsx:105|button|`Delete trip`|
|components/trip-context.tsx:125|Modal|`title="Edit trip" setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />`|
|components/trip-context.tsx:137|Modal|`title="Delete this trip?" This permanently removes “{trip.name}”, its saved places, and its itinerary. se`|
|components/trip-context.tsx:142|ErrorMessage|`message={deleteError}`|
|components/trip-context.tsx:144|button|`Keep trip`|
|components/trip-context.tsx:151|button|`{deleting ? "Deleting…" : "Delete permanently"}`|
|components/trip-form.tsx:53|form|`Trip name Destination Start date setStart(event.target.value)} required /> End date setEnd(event.target.`|
|components/trip-form.tsx:54|ErrorMessage|`message={error}`|
|components/trip-form.tsx:57|input|`name="name" placeholder="A few days in Tokyo" name="name" defaultValue={trip?.name} placeholder="A few da`|
|components/trip-form.tsx:67|input|`name="destination" placeholder="Tokyo, Japan" name="destination" defaultValue={trip?.destination} placeho`|
|components/trip-form.tsx:78|input|`name="start_date" name="start_date" type="date" value={start} onChange={(event) => setStart(event.target.`|
|components/trip-form.tsx:88|input|`name="end_date" name="end_date" type="date" min={start // undefined} value={end} onChange={(event) => set`|
|components/trip-form.tsx:99|p|`role="status" {tripLength(start, end)} {start === end ? "day" : "days"}`|
|components/trip-form.tsx:105|input|`name="timezone" placeholder="Asia/Tokyo" name="timezone" list="timezones" defaultValue={ trip?.timezone /`|
|components/trip-form.tsx:116|option|`key={zone} value={zone}`|
|components/trip-form.tsx:122|textarea|`name="description" placeholder="What are you looking forward to?" name="description" defaultValue={trip?.`|
|components/trip-form.tsx:131|button|`Cancel`|
|components/trip-form.tsx:139|button|`{busy ? "Saving…" : trip ? "Save trip" : "Create trip"}`|
|components/ui.tsx:11|div|`role="alert" {message} {retry && ( Try again )}`|
|components/ui.tsx:14|button|`Try again`|
|components/ui.tsx:37|dialog|`aria-label={title} {title} × {children}`|
|components/ui.tsx:47|button|`aria-label="Close dialog" ×`|

## Go HTTP boundary

- `GET /healthz`
- `GET /readyz`
- `GET /health`
- `POST /api/v1/trips/{trip}/jobs`
- `GET /api/v1/trips/{trip}/jobs`
- `GET /api/v1/trips`
- `POST /api/v1/trips`
- `GET /api/v1/trips/{trip}`
- `PATCH /api/v1/trips/{trip}`
- `DELETE /api/v1/trips/{trip}`
- `GET /api/v1/places/photo`
- `GET /api/v1/places/search`
- `GET /api/v1/trips/{trip}/places`
- `POST /api/v1/trips/{trip}/places`
- `PATCH /api/v1/trips/{trip}/places/{place}`
- `DELETE /api/v1/trips/{trip}/places/{place}`
- `GET /api/v1/trips/{trip}/suggestions`
- `POST /api/v1/trips/{trip}/suggestions`
- `GET /api/v1/trips/{trip}/organizer`
- `PUT /api/v1/trips/{trip}/organizer`
- `GET /api/v1/trips/{trip}/days`
- `POST /api/v1/planner-chat`
- `POST /api/v1/trip-chat`
- `POST /api/v1/trips/{trip}/days/{day}/generate-plan`
- `POST /api/v1/days/{day}/assistant-plan`
- `POST /api/v1/trips/{trip}/days/{day}/assistant`
- `POST /api/v1/days/{day}/activities`
- `PATCH /api/v1/activities/{activity}`
- `DELETE /api/v1/activities/{activity}`
- `PUT /api/v1/days/{day}/order`
- `/`
