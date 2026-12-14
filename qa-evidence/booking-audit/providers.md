# Booking import accuracy

**72 of 75 expected bookings were complete.** Across 74 synthetic messages, the importer offered 73 records. It kept only a basic first record from two unrelated flight confirmations in a single email and missed a Spanish-only stay. All three affected reservations count against the score. The test for these formats checks that a mixed message never transfers another traveler's flight into the wrong reservation. It also records the gaps.

| Sample | Complete | Correct checks | Missing | Incorrect |
| --- | ---: | ---: | ---: | ---: |
| Direct flights | 31/31 | 434/434 | 0 | 0 |
| Agency flights | 15/15 | 210/210 | 0 | 0 |
| Stays | 19/19 | 209/209 | 0 | 0 |
| Seven additional cases | 7/7 | 49/49 | 0 | 0 |
| Unsupported formats | 0/3 | 3/21 | 18 | 0 |
| **All** | **72/75 (96%)** | **905/923 (98.05%)** | **18/923 (1.95%)** | **0/923** |

We compared independently specified expectations with an authenticated organizer GET after saving through the browser. Each expected field counts once, including 13 intentional blanks for absent or invalid values. Of 910 expected nonempty values, 892 were present and correct. A complete record passes all listed checks. Only the selected fields contribute to these numbers. The record date and each flight segment's local date are separate persisted fields.

## What changed

- On Chromium the first 65 examples at `2a98f16` yielded 42 complete records and 812/853 correct checks, with 39 missing and two wrong. Flight tickets showed Qantas Hotels and easyJet holidays. `241065b` fixed those labels, missing sender and carrier matches, day-first stays and JPY totals. These same examples then matched 853/853.
- `005e126` reproduced a check-out day read as the guest count, a blank code filled with “Check-in”, a canceled stay offered for import and a forwarded cabin receipt absorbing a different hotel's booking. `05bab0f` fixed these cases. Compare the [canceled stay before](cancelled-stay-before.png) with [the filtered results](cancelled-stay-after.png).
- `23ffcea` reproduced a missing restaurant date and time and a cancellation policy mistaken for a cancellation. `da7d9d4` preserved the explicitly labeled meal at 10:00 on April 12, 2030 and the active stay.
- Separate duplicate exercise with 11 entries retained [all six distinct bookings](separate-stays.png) and suppressed all five repeats. Repeats included one repeated Gmail ID, a forward, a normalized code, a boarding pass and an agency copy. Distinct cases included a second room, a separate passenger code, a later departure and an unrelated hotel reusing a reference. The next scan offered zero new bookings. Separate passengers and rooms still look identical in Overview because the reference and seat appear only in details.
- A separate 11-message negative set offered zero imports. It included empty and corrupt data, synthetic PDF, ZIP and screenshot MIME parts, an unrelated login, three metasearch messages, a cancellation subject and a cancellation in the body.

## Provider matrix

The matrix uses one synthetic example per provider and booking type. Each score is a count of matched field checks. Dashes indicate no baseline comparison or no earlier mismatch. The same templates are rotated across providers. These tests measure local handling of known inputs. They cannot predict compatibility with live provider templates, OAuth or Gmail's search index. Flight templates include plain English, compact schedules, HTML tables and structured JSON-LD with Japanese display text. Stay templates include text and HTML with six currencies.

| Group | Provider | Format | Before | After | Earlier mismatches |
| --- | --- | --- | ---: | ---: | --- |
| Airline | American Airlines | text | 14/14 | 14/14 | — |
| Airline | Delta Air Lines | table | 14/14 | 14/14 | — |
| Airline | United Airlines | compact | 14/14 | 14/14 | — |
| Airline | Southwest Airlines | JSON-LD | 14/14 | 14/14 | — |
| Airline | Alaska Airlines | text | 14/14 | 14/14 | — |
| Airline | JetBlue | table | 14/14 | 14/14 | — |
| Airline | Spirit Airlines | compact | 14/14 | 14/14 | — |
| Airline | Frontier Airlines | JSON-LD | 13/14 | 14/14 | provider |
| Airline | Hawaiian Airlines | text | 14/14 | 14/14 | — |
| Airline | Air Canada | table | 14/14 | 14/14 | — |
| Airline | British Airways | compact | 14/14 | 14/14 | — |
| Airline | Lufthansa | JSON-LD | 14/14 | 14/14 | — |
| Airline | Air France | text | 14/14 | 14/14 | — |
| Airline | KLM | table | 12/14 | 14/14 | provider, airline |
| Airline | Emirates | compact | 12/14 | 14/14 | provider, airline |
| Airline | Qatar Airways | JSON-LD | 13/14 | 14/14 | provider |
| Airline | Singapore Airlines | text | 14/14 | 14/14 | — |
| Airline | Japan Airlines | table | 14/14 | 14/14 | — |
| Airline | All Nippon Airways | compact | 14/14 | 14/14 | — |
| Airline | Korean Air | JSON-LD | 14/14 | 14/14 | — |
| Airline | Asiana Airlines | text | 14/14 | 14/14 | — |
| Airline | Vietnam Airlines | table | 12/14 | 14/14 | provider, airline |
| Airline | EVA Air | compact | 12/14 | 14/14 | provider, airline |
| Airline | China Airlines | JSON-LD | 13/14 | 14/14 | provider |
| Airline | Cathay Pacific | text | 14/14 | 14/14 | — |
| Airline | Turkish Airlines | table | 12/14 | 14/14 | provider, airline |
| Airline | Qantas | compact | 12/14 | 14/14 | provider, airline |
| Airline | Ryanair | JSON-LD | 13/14 | 14/14 | provider |
| Airline | easyJet | text | 12/14 | 14/14 | provider, airline |
| Airline | AirAsia | table | 12/14 | 14/14 | provider, airline |
| Airline | VietJet Air | compact | 12/14 | 14/14 | provider, airline |
| Agency | Expedia | text | 14/14 | 14/14 | — |
| Agency | Booking.com | table | 14/14 | 14/14 | — |
| Agency | Priceline | compact | 14/14 | 14/14 | — |
| Agency | Trip.com | JSON-LD | 14/14 | 14/14 | — |
| Agency | Agoda | text | 14/14 | 14/14 | — |
| Agency | Travelocity | table | 14/14 | 14/14 | — |
| Agency | Orbitz | compact | 14/14 | 14/14 | — |
| Agency | CheapOair | JSON-LD | 13/14 | 14/14 | provider |
| Agency | Kiwi.com | text | 13/14 | 14/14 | provider |
| Agency | Hopper | table | 14/14 | 14/14 | — |
| Agency | Chase Travel | compact | 14/14 | 14/14 | — |
| Agency | American Express Travel | JSON-LD | 14/14 | 14/14 | — |
| Agency | Capital One Travel | text | 14/14 | 14/14 | — |
| Agency | Citi Travel | table | 13/14 | 14/14 | airline |
| Agency | Costco Travel | compact | 13/14 | 14/14 | airline |
| Stay | Airbnb | text | 11/11 | 11/11 | — |
| Stay | Booking.com | table | 11/11 | 11/11 | — |
| Stay | Agoda | text | 9/11 | 11/11 | date, checkout |
| Stay | Expedia | table | 11/11 | 11/11 | — |
| Stay | Hotels.com | text | 11/11 | 11/11 | — |
| Stay | Vrbo | table | 8/11 | 11/11 | date, checkout, total |
| Stay | Trip.com | text | 11/11 | 11/11 | — |
| Stay | Priceline | table | 11/11 | 11/11 | — |
| Stay | Hostelworld | text | 9/11 | 11/11 | date, checkout |
| Stay | Chase Travel | table | 11/11 | 11/11 | — |
| Stay | Capital One Travel | text | 11/11 | 11/11 | — |
| Stay | American Express Travel | table | 8/11 | 11/11 | date, checkout, total |
| Stay | Marriott | text | 11/11 | 11/11 | — |
| Stay | Hilton | table | 11/11 | 11/11 | — |
| Stay | Hyatt | text | 9/11 | 11/11 | date, checkout |
| Stay | IHG | table | 11/11 | 11/11 | — |
| Stay | Wyndham | text | 11/11 | 11/11 | — |
| Stay | Accor | table | 8/11 | 11/11 | date, checkout, total |
| Stay | Direct hotel | text | 11/11 | 11/11 | — |
| Additional | Restaurant | text | — | 5/5 | — |
| Additional | Cancellation terms | text | — | 4/4 | — |
| Additional | Forwarded twice | text | — | 9/9 | — |
| Additional | Missing values | table | — | 7/7 | — |
| Additional | Impossible date | text | — | 5/5 | — |
| Additional | Updated itinerary | text | — | 11/11 | — |
| Additional | Malformed markup | HTML | — | 8/8 | — |
| Unsupported | Bundled AA | text | — | 3/8 | — |
| Unsupported | Bundled UA | text | — | 0/8 | — |
| Unsupported | Spanish only | text | — | 0/5 | — |

The direct lodge has no mapped agency, so its provider field must stay empty. The Expedia case separates Expedia as ticket provider from American Airlines as marketing carrier. The message mentions SkyWest and Kayak. The data model has no independent operator or referral fields. Google Flights, Skyscanner and Kayak price or search messages were negative controls.

The 19 stay examples include a cabin booked through Airbnb, motel, homestay, resort, hotel, vacation rental, serviced apartment, extended stay, hostel, villa, guesthouse, bed and breakfast, multiple rooms, apartments, camping, glamping and a direct lodge. These use the existing Hotel and Airbnb categories. Room count, room type, host, coordinates, taxes, policy and payment status have no dedicated imported fields. Stay totals preserve currency as text.

## Field results across all 75 expectations

| Field | Correct | Missing | Incorrect |
| --- | ---: | ---: | ---: |
| `kind` | 73/75 | 2 | 0 |
| `provider` | 67/67 | 0 | 0 |
| `reference` | 73/75 | 2 | 0 |
| `date` | 73/75 | 2 | 0 |
| `origin` | 48/50 | 2 | 0 |
| `destination` | 48/50 | 2 | 0 |
| `airline` | 46/46 | 0 | 0 |
| `flight_number` | 48/50 | 2 | 0 |
| `departure_date` | 46/46 | 0 | 0 |
| `departure_time` | 67/69 | 2 | 0 |
| `arrival_date` | 46/46 | 0 | 0 |
| `arrival_time` | 68/70 | 2 | 0 |
| `seat` | 47/47 | 0 | 0 |
| `cabin` | 47/47 | 0 | 0 |
| `name` | 24/25 | 1 | 0 |
| `checkout` | 22/23 | 1 | 0 |
| `address` | 21/21 | 0 | 0 |
| `guests` | 20/20 | 0 | 0 |
| `total` | 21/21 | 0 | 0 |

The dates, airport pair and flight numbers come from the first leg in these single-leg fixtures. The time fields cover flights, stays and the restaurant start. The additional cases also check forwarding, omitted fields, an impossible date, a revised schedule, malformed HTML and JSON-LD, and cancellation terms.

## Reproduce locally

Use the isolated Waypoint E2E servers on 3100 and 18080. The Playwright fixtures mock Google sign-in and Gmail list and message responses. The UI, parser, trip-scoped API and test persistence run locally. No mailbox, AI service, real purchase or external reservation is involved. The mock returns the fixture IDs irrespective of search query. PDF, screenshot and ZIP parts verify skipping attachments only.

```sh
cd frontend
QA_RUN=provider-audit npx playwright test audit-providers.spec.ts --workers=1
QA_RUN=provider-audit-regression npx playwright test gmail.spec.ts gmail-flights.spec.ts flight-details.spec.ts stay-providers.spec.ts priceline-flight.spec.ts --project=chromium --workers=1
```

The provider run with the `a54ed1f` fixtures passed 21/21 in 1.6 minutes. Chromium, Firefox and WebKit produced identical field scores. Their repetitions count once. `2ed4914` added a property identity check and screenshot attachments to two scenarios. These passed 6/6 across the three engines in 36.8 seconds. The broader Chromium regression passed 43/43 in 1.6 minutes.

Inspect the per-browser `direct.json`, `platforms.json`, `rooms.json`, `stress.json` and `limits.json` attachments in `qa-evidence/runs/provider-audit/html/index.html`. The [inputs and expected values](../../frontend/tests/audit-providers.fixtures.ts) and [browser tests](../../frontend/tests/audit-providers.spec.ts) reproduce the comparison.
