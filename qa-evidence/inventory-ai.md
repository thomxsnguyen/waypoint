# Waypoint AI, generation and planning inventory

Initial inspection after the blind session. Each row tracks a distinct workflow rather than counting every decoration. Pending entries require browser evidence.

|ID|Objective · entry and controls|Expected behavior · test scenario|Playwright mapping|Status · observation and evidence|
|---|---|---|---|---|
|AI01|Start planning · landing Start planning or dashboard New trip|Intro gives way to a single destination question. Home and My trips allow exit.|journey, planner|PASS · blind/actions.txt opens planner|
|AI02|Answer quickly · Message Waypoint and Send|Enter submits once, Shift+Enter adds a line, blank disabled, 750 character limit, typing preserved on failure.|ai-intake|Pending|
|AI03|Correct a destination · suggestion, alternatives, Keep|Misspellings and partial names preserve the rest of the request. Typing edits the suggestion.|planner|Pending|
|AI04|Use location · Plan near me, Use my current location, Refresh, Try again|One permission request, editable nearby city, decline and slow response avoid overwriting typed text.|planner-location|Pending|
|AI05|Choose a trip from rough wishes · destination textbox|No invented destination. Clarification, budget and duration retention, destination switch.|ai-intake, live AI prompts|Pending|
|AI06|Supply an origin · departure prompt|Retain city even with abbreviated answer. Advance once.|ai-intake|FAIL · blind/actions.txt LA repeated until Los Angeles|
|AI07|Specify dates · start and duration prompts|Use date range or count, skip answered duration and preserve on correction.|ai-intake, generation journey|PARTIAL · blind/actions.txt Tokyo five-day request skipped duration|
|AI08|Specify party · count, companion|One person needs no further companion. Count or companion corrections retain all other fields.|ai-intake|FAIL · blind/actions.txt repeated for just me, Solo, I am traveling alone|
|AI09|Select local time zone · conditional follow-up|Invalid or missing zone requires clarification and blocks finalization.|ai-intake|Pending|
|AI10|Keep incomplete work · reload, back, next question|Tab retains brief, latest prompt, draft and optional preferences. In-flight failures allow retry.|ai-intake|Pending|
|AI11|Review and revise · summary, Travel preferences, optional textarea, Plan My Trip|Show all supplied details, edit conversationally, preserve preferences, transfer summary to creation. Handle storage failure.|ai-intake, generation journey|Pending|
|AI12|Generate trip · /trips/plan|Auth gate, create once, daily progressbar and status, final itinerary with revisitable stops.|generation journey|Pending|
|AI13|Recover generation · Try again, View your trip, Return to planner|Missing draft allows return. Partial failure resumes without duplication. Already planned days survive.|generation journey|Pending|
|AI14|Guest help · Ask Waypoint, close, Open My trips|General help and sign-in guidance. No authenticated changes.|blind, ai-intake|PASS · blind/actions.txt guest reply redirects to sign-in|
|AI15|Dashboard AI · Ask Waypoint, conversation and history|Propose a trip, await explicit approval, allow date changes or alternate requests.|ai-intake|Pending|
|AI16|Dashboard preview · Create trip and plan, Continue planning, save/open itinerary|First two days previewed and approved separately. Retry after outage. Confirm saved schedule.|ai-intake|Pending|
|AI17|Choose an existing trip · dashboard assistant list|Select linked trip. Show loading or error state. Close to return focus.|ai-intake|Pending|
|AI18|Day help · Ask Waypoint, schedule and café shortcuts, textbox, Enter, Send, Escape, Close|Read actual schedule and use follow-up context. No edits until confirmation. Check empty, working and failed requests.|ai-intake|Pending|
|AI19|Adjust timing · Apply change, undo, redo|Explicit confirmation, duration/time, persisted timing, stale edits rejected.|ai-intake|Pending|
|AI20|Day plan · proposed stops, replacement list, Save day or Add to itinerary, yes|Show additions and replacements. Reject by changing request. Check saved state after approve and stale proposal.|trip-chat, ai-intake|Pending|
|AI21|Organizer advice · Suggest activities|Activity suggestions disclose provider, show success/error, avoid mutating itinerary.|organizer|Pending|

No dedicated streaming tokens, generation cancel, general trip undo, multi-person expense negotiation or budget-constrained destination recommendation engine was found. Location and generation use both client state and a planner API. A mock tests integration mechanics only. Live trial answers are reported separately.
