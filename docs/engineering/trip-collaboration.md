# Trip collaboration

## Goal and scope

Signed-in travelers can plan one itinerary together. Changes appear after saving. The owner controls access. A traveler who can view a day can see the activity names, times, notes, map and saved places. The Organizer, booking details, expenses, Gmail, private trip description, assistant and background jobs stay with the owner.

This release covers the first three stages of the proposed design. Live cursors, presence, history, document-style text merging, email delivery and sharing the Organizer are outside this release.

## Try it locally

1. Start [the local app](../../README.md#run-locally). In a signed-in browser, open **My trips**, choose a trip you own and select **Share**.
2. Choose **Editor** or **Viewer**, then **Create link** and **Copy link**. Each person needs a separate link. The secret is shown once. If you lose the link, revoke it in **Pending links** and create a new one.
3. Open the link in another browser profile on the same computer. Sign into a different account, enter a display name and select **Join trip**. If sign-in loses the fragment, open the original link again after signing in. The trip now appears under **My trips** in both accounts.
4. Add an activity as an editor. It appears on the other traveler’s itinerary without a page refresh. Edit the same activity in both profiles and save one first. The other editor can compare both versions, choose **Combine with my edits** and check the result before saving. The form keeps the traveler’s edited fields and adopts the latest values for unchanged fields.
5. As the owner, change the editor to **Viewer**. Editing controls disappear. Choose **Remove** to end access. The removed account cannot reuse an already redeemed link.

![Share trip with one editor and controls to change or revoke access](images/trip-sharing.png)

An invitation is a secret link. Anyone who receives a forwarded copy could be the first to use it. Display names are self-reported. Revocation prevents future reads and writes but cannot recall printed, copied or downloaded data. A localhost URL is reachable on this computer only.

| Capability | Owner | Editor | Viewer |
| --- | --- | --- | --- |
| Read itinerary, activity notes, saved places and place notes, map and itinerary export | Yes | Yes | Yes |
| Save a place or add, change, move, reorder and remove activities | Yes | Yes | No |
| Change place notes or remove a saved place and its activities | Yes | No | No |
| Use private Organizer, assistant, bookings and jobs | Yes | No | No |
| Change trip details, manage access or delete the trip | Yes | No | No |

## Implementation plan

1. **Share a trip.** Keep the existing owner. Store editor and viewer memberships in PostgreSQL. The owner creates one single-use invitation link for each guest and sends it privately. The first other signed-in account to accept gets the selected role. Show the guest's chosen name to the owner, who can change their role or remove them. Expire links after seven days, store only a hash of each secret and support revocation. Prove that competing redemptions produce one membership and existing trips remain private.
2. **Edit together.** Authorize reads and writes in Go, including routes that take an activity ID alone. Recheck permissions under the trip lock. Let editors save places and add, edit, remove and reorder activities. Keep trip settings, saved place removal, deletion and access controls with the owner. Version activities and day ordering so a stale write fails with HTTP 409 and a traveler can review their draft. Test simultaneous writes, revoked users, viewers and unrelated accounts.
3. **Show saved changes live.** PostgreSQL advances the trip revision in the transaction that changes shared data. After success, the API wakes local listeners and uses Redis Pub/Sub across replicas. The authenticated WebSocket carries a revision and access state. The browser fetches authoritative data through the normal API, preserving open drafts. Reconcile against PostgreSQL after missed events and reconnects. Exercise two browsers, independent API replicas, disconnection and revocation locally.

## Data flow

```text
Owner or editor → authorized Go write → PostgreSQL commit
                                             ↓
                     local listeners + Redis Pub/Sub → other API replicas
                                             ↓
                     WebSocket revision → authorized read → updated itinerary
```

The single-process profile sends hints locally. The distributed profile uses one Redis subscription per API process with connected clients. The Go server uses `github.com/coder/websocket` for the protocol and checks the configured browser origin. The existing Clerk session token travels in the first frame. Only a revision, role and sharing flag travel back. The server rechecks the session and membership on updates and every five seconds. The browser reconnects with a fresh token and compares the current revision. This also covers a worker change or lost notification. Saved place details refresh on a separate counter to avoid repeating provider requests after a timing change.

The [API reference](api-reference.md#sharing-and-live-updates) describes request bodies, conflict handling and close codes. [Membership transactions](../../backend/internal/store/sharing.go), [authorized itinerary access](../../backend/internal/store/store.go) and [live notifications](../../backend/internal/httpapi/live.go) are the primary implementation points.

## Local verification

Tested locally on December 14, 2026. Start the [isolated test services](../../TESTING.md#reproduce-the-regression) and export `TEST_DATABASE_URL` and `TEST_REDIS_URL` in the current shell. Use a fresh Redis instance for a full regression run. The focused commands below run from the repository root.

### Access, concurrent writes and replica failure

Tested commit `567b33b`. The following command uses PostgreSQL, Redis and two local Go API processes with synthetic identities.

```sh
(cd backend && go test -race -count=1 -v ./internal/httpapi -run '^Test(ShareInvitationLifecycle|SingleUseTripInvite|SharedItinerary.*|LiveLocal|LiveFailover)$')
```

Selected output from the seven passing tests follows.

```text
replicas=2 write_to_push=17.478875ms replica_killed=1 reconnect_activities=2 demoted=viewer revoked_socket=4404 revoked_http=404
writers=20 saved=1 conflicts=19 committed_changes=1
accounts=20 accepted=1 denied=19 memberships=1
ok      waypoint/internal/httpapi    10.612s
```

The 17.48 ms measurement is one local sample from starting the write on one replica to receiving the WebSocket notification from the other. It excludes browser rendering. The test kills the process holding the connection, writes a second activity, connects to the surviving API and verifies both activities. It then verifies demotion and removal. This test connects directly to the processes. It measures neither load balancer routing nor AWS availability.

The full Go race run at `83dd9ad` passed 76 top-level tests. The two top-level skips were the Redis child-process entry point and the optional live Google Routes test. The parent Redis proof launched real child processes. `go vet ./...` passed.

### Two signed-in travelers

Tested commit `567b33b`. These cases use synthetic login sessions and place responses with the local Go API and PostgreSQL. They run on Chromium, Firefox and WebKit. The final case in the assistant suite checks that an approved timing edit advances both revisions once.

```sh
(cd frontend && QA_RUN=collab-current npm run test:e2e -- ai-intake.spec.ts trip-live.spec.ts trip-sharing.spec.ts --grep "day assistant guides unsupported|trip-live.spec|trip-sharing.spec" --workers=1)
```

```text
Running 21 tests using 1 worker
21 passed (53.3s)
```

The browser checks include a copied link, explicit acceptance, disabling a used link, revoking a pending one, live role changes, private routes, conflict review and recovery after a dropped connection. A date change that removed the open draft’s day left the draft visible and prevented submission. A new saved place caused one refresh of place details. Changing dates and adding a free-form activity caused none.

### Three simultaneous additions

In a separate local Chromium check at `db627d8`, the owner and two editors used three isolated browser profiles with synthetic accounts. To repeat the scenario, create two editor links, join once from each guest profile and open the same empty day in all three profiles. Leave the pages idle for 45 seconds. In each profile enter a different activity name, then submit all three together. Check that each activity appears exactly once and in the same order in all three profiles without reloading.

```text
contexts=3 roles=owner,editor,editor ws_opened=1,1,1
idle=45s concurrent_adds=3 observed=3,3,3 identical_order=true refreshes=0 ws_opened=1,1,1 elapsed_ms=206
```

The 206 ms spans the three clicks through the last browser assertion in one run. This check exercises independent additions. The 20-writer test above exercises conflicting edits to the same activity.

### Full browser regression

Tested commit `db627d8` on Chromium, Firefox and WebKit with retries disabled. The regular run includes the 21 focused checks. The second run checks that the owner can still open the manual reservation form when Gmail is unconfigured.

```sh
(cd frontend && QA_RUN=collab-full-final npm run test:e2e)
(cd frontend && QA_NO_GMAIL=1 QA_RUN=collab-unconfigured npm run test:e2e)
```

```text
Running 366 tests using 3 workers
366 passed (5.2m)
Running 3 tests using 3 workers
3 passed (4.1s)
```

The first full run had three failures. Two assertions still expected the activity and day revisions to stay unchanged after a confirmed edit. They now require each revision to advance once. A WebKit redirect test interrupted a photo lookup on the trip list. It now opens the legacy link directly and passed eight consecutive WebKit runs before the full rerun.

The production build and local health endpoints were checked separately. The automated browser suite uses a development-only sign-in adapter. Live Clerk sign-in and a remote deployment are outside these measurements.
