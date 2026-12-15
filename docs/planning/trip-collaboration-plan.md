# Trip collaboration plan

## Goal and scope

Signed-in travelers can plan one itinerary together. Changes appear after saving. The owner controls access. A traveler who can view a day can see the activity names, times, notes, map and saved places. The Organizer, booking details, expenses, Gmail, private trip description, assistant and background jobs stay with the owner.

This release covers the first three stages of the proposed design. Live cursors, presence, history, document-style text merging, email delivery and sharing the Organizer are outside this release.

## Access requirements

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
