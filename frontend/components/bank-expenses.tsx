"use client";
import { useState } from "react";
import { usePlaidLink } from "react-plaid-link";
import { ErrorMessage, Modal } from "@/components/ui";
import { json, useAPI } from "@/lib/api";
import type { Organizer, Trip } from "@/lib/types";

type Charge = {
  dismissed: boolean;
  category: string;
  location: string;
  description: string;
  channel: string;
  id: string;
  merchant: string;
  date: string;
  currency: string;
  cents: number;
  pending: boolean;
  assigned: boolean;
};
export function PurchaseDetails({ charge: c }: { charge: Charge }) {
  const category = c.category?.toLowerCase().replaceAll("_", " ");
  const source = [
    category && category.charAt(0).toUpperCase() + category.slice(1),
    c.channel === "in store"
      ? "In store"
      : c.channel === "online"
        ? "Online"
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="purchase-details">
      <div className="purchase-line">
        <strong>{c.merchant || c.description || "Card purchase"}</strong>
        <b className="purchase-amount">
          {c.currency === "USD"
            ? new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: "USD",
              }).format(c.cents / 100)
            : `${(c.cents / 100).toFixed(2)} ${c.currency || "(currency unavailable)"}`}
        </b>
      </div>
      <div className="muted">
        {c.date}
        {source && ` · ${source}`}
      </div>
      {c.location && <div>{c.location}</div>}
      {c.description && c.description !== c.merchant && (
        <div className="muted">Statement: {c.description}</div>
      )}
    </div>
  );
}
export type BankView = {
  enabled: boolean;
  connected: boolean;
  auto: boolean;
  sync_error: boolean;
  last_sync: string | null;
  charges: Charge[];
};
function LinkButton({
  token,
  connect,
  cancel,
}: {
  token: string;
  connect: (token: string, account: string) => void;
  cancel: () => void;
}) {
  const [selection, setSelection] = useState<{
    publicToken: string;
    accounts: { id: string; name: string }[];
  } | null>(null);
  const { open, ready, error } = usePlaidLink({
    token,
    onExit: cancel,
    onSuccess: (publicToken, metadata) => {
      if (metadata.accounts.length > 1 && publicToken) {
        setSelection({
          publicToken,
          accounts: metadata.accounts.map((a) => ({ id: a.id, name: a.name })),
        });
      } else {
        connect(publicToken ?? "", metadata.accounts[0]?.id ?? "");
      }
    },
  });
  if (selection)
    return (
      <>
        <p>Which test card should Waypoint sync?</p>
        {selection.accounts.map((a) => (
          <button
            className="secondary"
            key={a.id}
            onClick={() => connect(selection.publicToken, a.id)}
          >
            {a.name}
          </button>
        ))}
        <button className="quiet" onClick={cancel}>
          Cancel
        </button>
      </>
    );
  return (
    <>
      <button disabled={!ready} onClick={() => open()}>
        Open Plaid Sandbox
      </button>
      <button className="quiet" onClick={cancel}>
        Cancel
      </button>
      {error && (
        <p role="alert">Plaid Link could not load. Cancel and retry.</p>
      )}
    </>
  );
}

export function BankExpenses({
  trip,
  bank,
  organizer,
  reload,
}: {
  trip: Trip;
  bank: BankView;
  organizer: Organizer;
  reload: () => void;
}) {
  const api = useAPI();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [disconnect, setDisconnect] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const dismissedCount = bank.charges.filter((c) => c.dismissed).length;
  const [allDates, setAllDates] = useState(true);
  const [limit, setLimit] = useState(10);
  const path = `/api/v1/trips/${trip.id}/bank`;
  async function act(action: string, options: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<string>(
        path,
        json("POST", { action, ...options }),
      );
      if (action === "link") setToken(result);
      if (action === "connect") setToken("");
      if (action === "disconnect") setDisconnect(false);
      if (action === "sample")
        setMessage(
          "Sample dinner submitted. It will appear after Plaid processes it and Waypoint syncs.",
        );
      reload();
    } catch (e) {
      setError((e as Error).message);
      if (action === "connect") setToken("");
      reload();
    } finally {
      setBusy(false);
    }
  }
  const visible = bank.charges.filter(
    (c) =>
      (!c.dismissed || showDismissed) &&
      (c.assigned ||
        allDates ||
        (c.date >= trip.start_date && c.date <= trip.end_date)),
  );
  return (
    <section className="panel bank-panel">
      <header className="bank-heading">
        <h3>Bank transactions</h3>
        {bank.connected && (
          <p className="muted bank-sync">
            {bank.sync_error
              ? "Sync failed. Waypoint will retry."
              : bank.last_sync
                ? `Last synced ${new Date(bank.last_sync).toLocaleString()}`
                : "Waiting for the first sync…"}
          </p>
        )}
      </header>
      <ErrorMessage message={error} />
      <p role="status">{message}</p>
      <fieldset disabled={busy} aria-label="Bank transactions">
        {bank.connected ? (
          <>
            <details className="bank-settings">
              <summary>Card settings</summary>
              <label>
                <input
                  type="checkbox"
                  checked={bank.auto}
                  onChange={(e) =>
                    void act("rule", { enabled: e.target.checked })
                  }
                />{" "}
                <span>
                  Auto-add purchases during this trip
                  <small>
                    {trip.start_date} – {trip.end_date}
                  </small>
                </span>
              </label>
              <div className="actions">
                <button
                  className="secondary"
                  onClick={() => void act("sample")}
                >
                  Simulate $45 dinner
                </button>
                <button
                  className="quiet danger"
                  onClick={() => setDisconnect(true)}
                >
                  Disconnect test card
                </button>
              </div>
            </details>
          </>
        ) : (
          bank.enabled && (
            <>
              <p>
                Choose First Platypus Bank in Sandbox, sign in with user_good /
                pass_good, and select Plaid Credit Card ending in 3333.
              </p>
              {token ? (
                <LinkButton
                  token={token}
                  cancel={() => setToken("")}
                  connect={(publicToken, account) =>
                    void act("connect", { publicToken, account })
                  }
                />
              ) : (
                <button onClick={() => void act("link")}>
                  Connect test card
                </button>
              )}
            </>
          )
        )}
        <div className="bank-filters">
          {bank.connected && (
            <label>
              <input
                type="checkbox"
                checked={allDates}
                onChange={(e) => {
                  setAllDates(e.target.checked);
                  setLimit(10);
                }}
              />{" "}
              Outside trip dates
            </label>
          )}
          {dismissedCount > 0 && (
            <label>
              <input
                type="checkbox"
                checked={showDismissed}
                onChange={(e) => {
                  setShowDismissed(e.target.checked);
                  setLimit(10);
                }}
              />{" "}
              Dismissed ({dismissedCount})
            </label>
          )}
        </div>
        {visible.length === 0 && bank.connected && (
          <p>
            {allDates
              ? dismissedCount
                ? "Your synced purchases are dismissed. Show them above to review or restore them."
                : "No purchases available to review yet."
              : "No purchases to review for these trip dates."}
          </p>
        )}
        <ul className="bank-purchases">
          {visible.slice(0, limit).map((c) => (
            <li key={c.id}>
              <PurchaseDetails charge={c} />
              <small className="bank-status">
                {c.pending
                  ? "Pending"
                  : c.assigned
                    ? "In trip budget"
                    : c.date < trip.start_date || c.date > trip.end_date
                      ? "Outside trip dates"
                      : ""}
              </small>
              <div className="actions">
                {bank.enabled && (
                  <>
                    {c.dismissed ? (
                      <button
                        className="small secondary"
                        onClick={() => void act("restore", { charge: c.id })}
                      >
                        Restore purchase
                      </button>
                    ) : c.assigned ? (
                      <button
                        className="quiet"
                        onClick={() => void act("exclude", { charge: c.id })}
                      >
                        Remove from budget
                      </button>
                    ) : (
                      !c.pending &&
                      c.currency === "USD" && (
                        <>
                          <button
                            className="small"
                            onClick={() => void act("assign", { charge: c.id })}
                          >
                            Add to trip
                          </button>
                          {organizer.expenses.map(
                            (e, i) =>
                              e.cents === c.cents && (
                                <button
                                  key={i}
                                  className="small quiet"
                                  onClick={() =>
                                    void act("assign", {
                                      charge: c.id,
                                      manualIndex: i,
                                      revision: organizer.revision,
                                    })
                                  }
                                >
                                  Match {e.name}
                                </button>
                              ),
                          )}
                          <button
                            className="small quiet"
                            onClick={() =>
                              void act("exclude", { charge: c.id })
                            }
                          >
                            Dismiss purchase
                          </button>
                        </>
                      )
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
        {visible.length > limit && (
          <button className="secondary" onClick={() => setLimit(limit + 10)}>
            Show more purchases
          </button>
        )}
      </fieldset>
      {disconnect && (
        <Modal
          title="Disconnect test card?"
          onClose={() => !busy && setDisconnect(false)}
        >
          <p>
            Sync will stop for all your trips. Purchases already added to
            budgets will remain.
          </p>
          <ErrorMessage message={error} />
          <div className="actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setDisconnect(false)}
            >
              Keep connected
            </button>
            <button
              className="danger-fill"
              disabled={busy}
              onClick={() => void act("disconnect")}
            >
              Disconnect
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
