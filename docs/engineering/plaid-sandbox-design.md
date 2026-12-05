# Plaid Sandbox prototype for trip spending

**Status** — Sandbox prototype on `feature/bank-expense-import`. It supports one synthetic US credit card per user and USD trip budgets. [Setup and verification](plaid-sandbox-setup.md)

## Traveler experience

A traveler sets a $1,500 budget in the trip Organizer and connects a test credit card. Later, they pay $45 for dinner and close Waypoint. When Plaid makes the posted purchase available, Waypoint syncs it in the background. On their next visit, the traveler sees the merchant, amount, date, and last successful sync time. Issuer and provider updates determine when a purchase appears. [Plaid Transactions overview](https://plaid.com/docs/transactions/)

By default, **Add to trip** assigns a suggested purchase to the trip. For automatic budgeting, the traveler can enable **Automatically add posted purchases from this card during this trip**. Show the card and date range before confirmation. If two trip rules match, ask the traveler to choose. Let them exclude a purchase and remember that choice across syncs. Flights or hotels booked before departure can be selected manually.

## Connection and background sync

1. **Connect.** The signed-in traveler launches Sandbox Link from the Organizer. The Go API creates the Link token for the authenticated user, requests Transactions access, and exchanges the returned public token server-side. Persist the Item ID, selected account, user ID, and encrypted access token. Keep credentials, tokens, and transaction payloads out of logs. [Plaid Link](https://plaid.com/docs/link/)
2. **Initialize.** After exchange, call `/transactions/sync` to initialize the Item. Show “Waiting for transactions” while the initial history is being prepared. [Sync integration guide](https://plaid.com/docs/transactions/sync-migration/)
3. **Refresh in the background.** Receive verified `SYNC_UPDATES_AVAILABLE` notifications at an HTTPS endpoint and enqueue durable work for the known Item before acknowledging. Process one sync per Item at a time. Read all pages from its saved cursor and commit additions, modifications, removals, and the new cursor together. Retry transient failures from the last committed cursor. A periodic reconciliation job can recover missed notifications. [Transactions API](https://plaid.com/docs/api/products/transactions/) · [Webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/)
4. **Disconnect.** Authenticate the owner, stop scheduling syncs, revoke the Item through Plaid, and delete its local token and unassigned transactions. Explain before confirmation that previously accepted expenses will remain as trip records. A queued sync must recheck connection state before writing. [Item API](https://plaid.com/docs/api/items/)

## Integration with the existing Organizer

Waypoint already stores budgets and manual expenses in integer cents and uses an Organizer revision to protect concurrent edits. Keep synced bank transactions in separate records keyed by connection and provider transaction ID. Store the trip assignment separately and enforce at most one assignment per bank transaction. A background update should never replace the Organizer JSON document. [Organizer model](../../backend/internal/domain/organizer.go) · [Revision handling](../../backend/internal/store/organizer.go)

Compute spending from manual expenses and assigned posted USD transactions. Allow a traveler to match a charge to an existing manual expense so it contributes once. Show pending charges separately, reconcile a posted replacement using the provider’s pending transaction reference when available, and remove reversed charges from totals. Treat a posted refund as a credit only when assigned to the trip. Exclude card payments and transfers from automatic assignment. Show foreign-currency charges for review until a USD amount is available. Apply ownership checks to both the connection and the destination trip.

## Acceptance checks

| Scenario | Expected result |
| --- | --- |
| $1,500 budget, auto-add enabled, $45 dinner posts while the app is closed | On return, spent is $45 and remaining is $1,455. |
| Suggested purchase with auto-add disabled | The purchase appears for review. Spending changes only after assignment. |
| $45 pending authorization settles at $54 | One posted expense contributes $54. Remaining is $1,446. |
| Duplicate webhook or interrupted multi-page sync | Retrying produces the same transactions, assignments, and totals. |
| Two matching trips, manually recorded purchase, or excluded charge | An ambiguous purchase awaits review, a matched expense counts once, and an exclusion survives replay. |
| Another user requests the connection or assigns its transaction | Access is denied. Their trip and transaction data stay private. |
| Disconnect during an in-flight sync | No new transactions appear after disconnect. Accepted trip records retain their amounts. |

Use deterministic provider fixtures in CI. For a manual provider check, use Sandbox credentials, a test institution, and an HTTPS callback reachable by Plaid. Close the browser, trigger a Sandbox transaction update, then reopen the Organizer and verify the balance and sync time. Production enrollment, real-account consent, and multi-currency conversion are follow-up work. [Plaid Sandbox](https://plaid.com/docs/sandbox/)
