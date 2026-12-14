# Planner and assistant checks

## Environments and evidence

The [blind session](blind/actions.txt) came first. [Public planner responses](intake-before/undecided.json) and [the short Tokyo attempt](intake-before/solo.json) used a clean Chromium profile at localhost:3000 with local inference. The public run never signed in or created a trip. The opt-in browser script only permits the planner-chat API path. It compares each response with the displayed heading, tab-local brief, turn count and latest message. A repeated heading can be appropriate if the user never supplies a departure city.

The isolated run uses the test UI on localhost:3100 and the e2e Go service on 18081, backed by local Ollama through port 18434. Authentication, Maps and Places are test fixtures. Only synthetic trips are written there. The regular Playwright suite uses port 18080, deterministic planner responses and the real test database. The [first dashboard failure](intake-before/dashboard.png) showed one day preview and no usable retry control when day two failed. The fixed assistant retained day one, retried day two only and created one trip. API reads showed activity counts [0, 0] before either save, [1, 0] after saving the first day and [1, 1] after the second save and reload.

## Live intake

|Scenario|Before|After|
|---|---|---|
|A · "I want to go to Tokyo for 5 days. Plan everything for me."|Three repeated departure questions in the four-turn public run. The longer blind session also got stuck on the companion question.|[Tokyo review](intake-after/solo.json) after the opening prompt, “LA”, “April 10, 2027” and “1”. Four responses, no repeats, Los Angeles to Tokyo, April 10–14, Solo, Asia/Tokyo. The four observed response waits added up to 14.620 seconds.|
|B · "I have $1,500 and a week off. Where should I go?" followed by the 20 informal prompts|Ignored Japan, turned tomorrow into January 15 and read five travelers as two. An [intermediate run](intake-before/intermediate.json) also mistook a switch to Korea for a departure city.|[The final run](intake-after/undecided.json) kept seven days, switched Japan to Korea, set December 15–21 from the browser's December 14 reference, and recorded five travelers. The $1,500 remained editable preference text. The planner gave no tailored recommendation or cost guarantee.|
|C · "Plan a 4-day Las Vegas trip for 6 friends."|[The isolated model](intake-before/group.json) returned zero days and no companion type.|[Retest](intake-after/group.json) extracted Las Vegas, four days and six friends. It asked for the origin. This was a single-turn extraction check.|

Across the final A and B runs, all 25 HTTP requests succeeded and matched the rendered question and saved tab state. Median time from Enter to visible loading feedback was 10 ms, range 4–109 ms. Median time to a rendered answer and matching stored state was 5,311 ms, range 2,682–13,822 ms. These are local automation observations with varying machine load. Two earlier reruns stopped on HTTP 503, [one during concurrent checks](intake-after/concurrent-timeout.json) at 20,024 ms and [one during a single intake session](intake-after/timeout.json) at 20,293 ms. Both preserved the draft for retry.

The 20 supplied messages ran within one conversation after B's opening question. Eighteen of 21 answers repeated the previous heading. Many asked for the missing departure city even when the rest of the draft changed. This remains a poor path for someone waiting for suggestions.

|Messages in submission order|What the intake recorded|
|---|---|
|“idk just make it fun”, “somewhere cheap”|Asked for a destination both times. No recommendation.|
|“plan japan for me”|Japan. Asked for origin.|
|“i dont wanna walk that much”, “make it cheaper”|Kept the existing budget. Neither message produced a new constraint.|
|“actually lets do korea instead”|Changed destination and kept origin empty.|
|“can u just do everything”, “remove that”|Repeated the origin question. No change.|
|“move it to tomorrow”|Moved the start to December 15, retaining seven days.|
|“i wanna sleep in”, “add some good food places”, “nothing before 10am”|No time or food constraint appeared in the draft.|
|“we already have a hotel”, “make day 3 less packed”, “keep my reservations but change everything else”|No reservation or day was created or modified.|
|“what if it rains”, “we have a flight at 6pm”, “nvm undo that”|No contingency plan, flight or undo change was recorded.|
|“actually theres 5 of us now”|Five travelers.|
|“make it more organized”|Retained the existing brief and asked for the origin.|

## Day assistant

The [original live session](intake-before/day.json) contained 16 consecutive requests after selecting a seeded trip. Seven returned HTTP 503, two returned HTTP 400 and seven proposed replacing the same garden visit. The Places fixture returns a fixed museum and temple, so these results say nothing about restaurant search quality. The failure was choosing a replacement action in response to a removal, an undo, a different day's edit and a precise request to move the first stop to 11:30 am. The [last preview](intake-before/day.png) was never approved. Reads of all five days and the organizer after every turn found no unapproved changes.

The [focused rerun](intake-after/day.json) exercised the five corrected paths against the isolated API. Unsupported requests got guidance on Remove, Itinerary day, selecting Day 3 and Undo timing edit. A complete time request offered only [09:00 → 11:30](intake-after/day.png). All five checks preserved the schedule before approval. The script approved just the timing change and verified every activity field and the full organizer against the saved originals. The first start time was the only difference. The $1,500 budget and two synthetic reservations stayed intact. [Reloading](intake-after/day-reload.png) showed the new time. These five paths resolve before inference. They cannot establish general model reliability or demonstrate that the model can plan around reservations.

## Reproduction

Run the browser commands from frontend with the test services described in [TESTING.md](../TESTING.md) and a Node version that executes TypeScript directly. Run the two inference scripts sequentially. The scripts pace requests to respect the configured rate limits. Set a different QA_OUTPUT directory for each experiment to avoid overwriting prior transcripts.

```sh
QA_RUN=intake npm run test:e2e -- ai-intake.spec.ts --project=chromium
QA_ISOLATED=1 QA_OUTPUT=../qa-evidence/runs/new-intake node tests/ai-intake.live.ts
QA_ISOLATED=1 QA_SCENARIO=C QA_OUTPUT=../qa-evidence/runs/new-group node tests/ai-intake.live.ts
QA_GUARDS_ONLY=1 QA_OUTPUT=../qa-evidence/runs/new-guards node tests/ai-day.live.ts
QA_OUTPUT=../qa-evidence/runs/new-day node tests/ai-day.live.ts
```

From backend, run `go test -race -count=1 -run '^Test(Day|Planner)' ./internal/httpapi` for the date, party, correction and assistant checks. [Earlier failures](intake-before/go.txt) and [the passing run](intake-after/go.txt) record the affected cases. The Go planner tests supply model responses to the real handler, including inconsistent answers. They run without an Ollama server.
