# Trip collaboration

## Goal and scope

Two signed-in travelers can plan one itinerary together. Changes appear after saving. The owner controls access. A traveler who can view a day can see the activity names, times, notes, map and saved places. The Organizer, booking details, expenses, Gmail, private trip description, assistant and background jobs stay with the owner.

This release covers the first three stages of the proposed design. Live cursors, presence, history, document-style text merging, email delivery and sharing the Organizer are outside this release.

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

## Delivery checks

Use isolated PostgreSQL and Redis instances, synthetic users and test places. Run the API tests with Go's race detector. Run the shared-trip journey in Chromium, Firefox and WebKit. Record local commands, measured results and the tested commit. No live invitations, production deployment or Gmail access are required.
