# Test bank spending in Waypoint

The Organizer connects one synthetic US credit card per traveler. A Go worker syncs posted and pending transactions while the app is closed. A posted USD charge counts toward a trip when the traveler adds it or enables an eligible automatic assignment rule.

## Configure the worktree

1. Open the `feature/bank-expense-import` checkout. Use Docker Desktop with Compose 2.24.4 or newer. The banking override runs its own PostgreSQL volume, frontend on port 3200, and API on 18081.
2. If this checkout has no `.env`, copy `.env.example` to `.env`. Set `POSTGRES_PASSWORD`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `AUTH_ISSUER` as described in the [project README](../../README.md). Use a Clerk development application that allows sign-in from `http://localhost:3200`. Google Maps credentials are optional for the Organizer.
3. In the [Plaid Dashboard](https://dashboard.plaid.com/developers/keys), obtain your client ID and **Sandbox** secret. Set `PLAID_CLIENT_ID` and `PLAID_SANDBOX_SECRET` in the ignored worktree `.env`. These values belong only on the API.
4. Set `BANK_TOKEN_KEY` to the output of `openssl rand -base64 32` if it is empty. Keep this value across restarts. The API uses it to decrypt stored Item tokens.
5. From this worktree, start the isolated stack.

```sh
docker compose -p waypoint-bank -f compose.yaml -f compose.bank-sandbox.yaml up -d --build
curl --fail http://localhost:18081/health
```

Open [the Sandbox app](http://localhost:3200). The separate database starts empty. For startup diagnostics, use `docker compose -p waypoint-bank -f compose.yaml -f compose.bank-sandbox.yaml logs --tail=80 api`.

## Try a purchase

1. Sign in and create a trip whose date range includes today in UTC. Open **Organizer**, set a USD budget, and select **Connect test card → Open Plaid Sandbox**.
2. Search for **First Platypus Bank** (the standard non-OAuth institution). Enter `user_good` and `pass_good`, then select **Plaid Credit Card ending in 3333**. If Link reports “No compatible accounts,” return to institution selection and use this bank and test login. Wait for the first successful sync. Synthetic history can include pre-existing purchases. [Plaid test credentials](https://plaid.com/docs/sandbox/test-credentials/)
3. Record the current remaining budget, then choose **Simulate $45 dinner** once. The button creates a new purchase at Plaid. You can close the browser and return later. The API checks for updates every minute and the open Organizer refreshes every 15 seconds. Provider processing can take longer. [Sandbox transaction creation](https://plaid.com/docs/api/sandbox/#sandboxtransactionscreate)
4. Look for **Waypoint test dinner** and choose **Add to trip**. Remaining budget should fall by $45 and stay at that value after another sync. If you already entered a $45 manual expense, choose **Match** to replace it with the bank charge. For a different trip date range, select **Include purchases outside trip dates**.
5. To try automatic assignment, enable the checkbox for this trip before creating another purchase. Only newly synced or modified, categorized, posted USD purchases in the trip date range qualify. Overlapping trip rules, missing categories, transfers, and credits require review. Pending transactions stay outside the total. **Disconnect test card** stops syncing across trips and keeps assigned expenses.

## Optional webhook delivery

The local worker runs with `PLAID_WEBHOOK_URL` empty. To exercise push notifications, arrange an HTTPS endpoint reachable by Plaid that forwards **POST /api/v1/bank/webhook** to the local API on port 18081. Set `PLAID_WEBHOOK_URL` to the full HTTPS callback URL and recreate the API before linking the card. If already linked, disconnect and reconnect to register the URL on the new Item. Waypoint verifies the signed notification and queues a sync. Periodic polling also recovers updates after downtime. [Webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/)

## Automated checks and shutdown

The Go integration tests use real PostgreSQL and a local Plaid HTTP fixture. The banking browser test exercises the Organizer with a simulated transaction feed. Both run in the ordinary CI suites without Plaid credentials. See the [testing guide](../../documentation/testing.md) for commands. The manual Link walkthrough above tests the provider connection.

To stop this worktree’s stack and retain its data:

```sh
docker compose -p waypoint-bank -f compose.yaml -f compose.bank-sandbox.yaml down
```

For a failed sync, check the API is running, the credentials are for Sandbox, and the encryption key matches the one used on connection. A successful sync updates the timestamp even if Plaid has no new transactions. The [prototype design](plaid-sandbox-design.md) describes assignment, refunds, and ownership.
