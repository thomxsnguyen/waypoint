"use client";
import { useState, type ReactNode, type FormEvent } from "react";
import Link from "next/link";
import { useTrip } from "@/components/trip-context";
import { ErrorMessage } from "@/components/ui";
import { APIError, json, useAPI, useResource } from "@/lib/api";
import { kinds } from "@/lib/gmail";
import type { Organizer } from "@/lib/types";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
const value = (form: FormData, key: string) =>
  String(form.get(key) ?? "").trim();
function Field({
  label,
  type = "text",
  optional = false,
}: {
  label: string;
  type?: string;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <input name={label} type={type} maxLength={200} required={!optional} />
    </label>
  );
}
function EntryForm({
  action,
  submit,
  children,
}: {
  action: string;
  submit: (form: FormData) => Promise<boolean>;
  children: ReactNode;
}) {
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form onSubmit={send}>
      {children}
      <button>{action}</button>
    </form>
  );
}
function Rows({
  items,
  remove,
}: {
  items: ReactNode[];
  remove: (index: number) => void;
}) {
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>
          <span>{item}</span>
          <button
            type="button"
            className="quiet small"
            onClick={() => remove(i)}
          >
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}
function Amount({ label, min }: { label: string; min: number }) {
  return (
    <label>
      {label}
      <input
        type="number"
        name="amount"
        min={min}
        max="999999999.99"
        step="0.01"
        required
      />
    </label>
  );
}
export default function OrganizerPage() {
  const { trip } = useTrip();
  return <Workspace key={trip.id} id={trip.id} />;
}
function Workspace({ id }: { id: string }) {
  const path = `/api/v1/trips/${id}/organizer`;
  const api = useAPI();
  const resource = useResource<Organizer>(path);
  const [saved, setSaved] = useState<Organizer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const o =
    saved && saved.revision >= (resource.data?.revision ?? 0)
      ? saved
      : resource.data;
  if (!o)
    return (
      <>
        <ErrorMessage message={resource.error} retry={resource.reload} />
        {resource.loading && <p>Loading organizer…</p>}
      </>
    );
  const current = o;
  async function save(change: Partial<Organizer>) {
    setBusy(true);
    setError("");
    try {
      setSaved(
        await api<Organizer>(path, json("PUT", { ...current, ...change })),
      );
      return true;
    } catch (e) {
      setError((e as Error).message);
      setSaved(current);
      if (e instanceof APIError && e.status === 409) resource.reload();
      return false;
    } finally {
      setBusy(false);
    }
  }
  const spent = o.expenses.reduce((sum, e) => sum + e.cents, 0);
  return (
    <>
      <h2>Travel organizer</h2>
      <ErrorMessage message={error || resource.error} />
      <fieldset className="organizer" disabled={busy}>
        <section className="panel">
          <h3>Trip budget</h3>
          <dl className="budget-summary">
            <div><dt>Planned budget</dt><dd>{money(o.budget)}</dd></div>
            <div><dt>Recorded expenses</dt><dd>{money(spent)}</dd></div>
          </dl>
          <p className={o.budget && spent > o.budget ? "warning" : "muted"} role="status">
            {o.budget === 0 ? "Set a budget to see how much is left." : spent > o.budget ? `Over budget by ${money(spent - o.budget)}` : `Remaining ${money(o.budget-spent)}`}
          </p>
          <EntryForm
            action="Set budget"
            submit={(f) =>
              save({ budget: Math.round(Number(value(f, "amount")) * 100) })
            }
          >
            <Amount label="Budget (USD)" min={0} />
          </EntryForm>
          {o.expenses.length > 0 && <details><summary>Spending by category</summary><dl>{Array.from(new Set(o.expenses.map((e) => e.category))).map((category) => <div key={category}><dt>{category}</dt><dd>{money(o.expenses.filter((e) => e.category === category).reduce((total, e) => total + e.cents, 0))}</dd></div>)}</dl></details>}
          <h4>Expenses</h4>
          <Rows
            items={o.expenses.map(
              (e) => `${e.name} · ${e.category} · ${money(e.cents)}`,
            )}
            remove={(i) =>
              save({ expenses: o.expenses.filter((_, j) => j !== i) })
            }
          />
          <EntryForm
            action="Add expense"
            submit={(f) =>
              save({
                expenses: [
                  ...o.expenses,
                  {
                    name: value(f, "Expense"),
                    category: value(f, "Category"),
                    cents: Math.round(Number(value(f, "amount")) * 100),
                  },
                ],
              })
            }
          >
            <Field label="Expense" />
            <Field label="Category" />
            <Amount label="Amount (USD)" min={0.01} />
          </EntryForm>
        </section>
        <section className="panel">
          <h3>Reservations</h3>
          <Rows
            items={o.reservations.map((r) =>
              <>
                {[r.date, r.kind, r.name, r.reference].filter(Boolean).join(" · ")}{" "}
                {r.id && <Link href={`/trips/${id}/bookings/${r.id}`}>View details →</Link>}
              </>,
            )}
            remove={(i) =>
              save({ reservations: o.reservations.filter((_, j) => j !== i) })
            }
          />
          <EntryForm
            action="Add reservation"
            submit={(f) =>
              save({
                reservations: [
                  ...o.reservations,
                  {
                    kind: value(f, "kind"),
                    name: value(f, "Reservation name"),
                    date: value(f, "Date"),
                    reference: value(f, "Confirmation reference"),
                  },
                ],
              })
            }
          >
            <label>
              Type
              <select name="kind">
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <Field label="Reservation name" />
            <Field label="Date" type="date" />
            <Field label="Confirmation reference" optional />
          </EntryForm>
        </section>
      </fieldset>
      <Suggestions id={id} />
    </>
  );
}

function Suggestions({ id }: { id: string }) {
  const path = `/api/v1/trips/${id}/suggestions`;
  const api = useAPI();
  const config = useResource<{ enabled: boolean }>(path);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!config.data?.enabled) return null;
  async function generate() {
    setBusy(true);
    setError("");
    try {
      setResult(await api<string>(path, json("POST")));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h3>AI travel suggestions</h3>
      <p>
        Share the trip destination with the configured model for activity ideas.
      </p>
      <button disabled={busy} onClick={generate}>
        {busy ? "Generating…" : "Suggest activities"}
      </button>
      <ErrorMessage message={error} />
      {result && <p style={{ whiteSpace: "pre-wrap" }}>{result}</p>}
    </section>
  );
}
