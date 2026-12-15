import { useState } from "react";
import { ErrorMessage } from "@/components/ui";
import type { Booking } from "@/lib/gmail";
import type { Organizer } from "@/lib/types";
import { Amount, Field, EntryForm, value } from "./entry-fields";
import styles from "./organizer.module.css";

export type Expense = Organizer["expenses"][number];
export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );

// Only prefill dollar prices in an unambiguous numeric format. Leave foreign
// currencies and ambiguous separators untouched so travelers can enter USD.
function dollars(raw = "") {
  const match =
    /^(USD\s*\$?|US\$|\$)?\s*(\d+(?:\.\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?)\s*(USD)?$/i.exec(
      raw.trim(),
    );
  if (!match || (!match[1] && !match[3])) return;
  const amount = Number(match[2].replaceAll(",", ""));
  if (amount > 0 && amount <= 999999999.99) return amount;
}

export function BookingCost({
  booking,
  expense,
  onAdd,
}: {
  booking: Booking;
  expense?: Expense;
  onAdd: () => void;
}) {
  const total = booking.details?.total;
  if (!total && !expense) return null;
  const cancelled = booking.status === "cancelled";
  return (
    <div className={styles.cost}>
      {total && <strong>{total}</strong>}
      {expense ? (
        <small>
          In budget · {money(expense.cents)}
          {cancelled && " · Review any refund"}
        </small>
      ) : (
        booking.id &&
        !cancelled && (
          <button type="button" className={styles.textButton} onClick={onAdd}>
            Add to budget
          </button>
        )
      )}
    </div>
  );
}

function Shares({ travelers, cents }: { travelers: string[]; cents: number }) {
  // Assign leftover pennies in entry order so shares always sum to the expense.
  const share = Math.floor(cents / travelers.length);
  const remainder = cents % travelers.length;
  return (
    <dl className={styles.shares}>
      {travelers.map((name, index) => (
        <div key={index}>
          <dt>{name}</dt>
          <dd>{money(share + (index < remainder ? 1 : 0))}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SplitSummary({ expense }: { expense: Expense }) {
  const { travelers, cents } = expense;
  if (!travelers?.length) return null;
  return (
    <details>
      <summary>Split between {travelers.length} travelers</summary>
      <Shares travelers={travelers} cents={cents} />
    </details>
  );
}

function passengerNames(booking?: Booking) {
  const names = new Map<string, string>();
  for (const name of [
    ...(booking?.details?.passengers ?? []),
    ...(booking?.details?.segments?.flatMap((s) => s.passengers ?? []) ?? []),
  ])
    names.set(name.trim().toLowerCase(), name.trim());
  return [...names.values()].join("\n");
}

export function ExpenseForm({
  booking,
  expenses,
  submit,
}: {
  booking?: Booking;
  expenses: Expense[];
  submit: (expense: Expense, linkExisting?: boolean) => Promise<boolean>;
}) {
  const total = booking?.details?.total;
  const initial = dollars(total);
  const [cents, setCents] = useState(Math.round((initial ?? 0) * 100));
  const [split, setSplit] = useState(false);
  const [names, setNames] = useState(() => passengerNames(booking));
  const [attempted, setAttempted] = useState(false);
  const [duplicate, setDuplicate] = useState<Expense>();
  const travelers = split
    ? names
        .split(/\r?\n/)
        .map((name) => name.trim())
        .filter(Boolean)
    : undefined;
  let issue = "";
  if (travelers) {
    if (travelers.length < 2 || travelers.length > 50)
      issue = "Enter 2 to 50 travelers, one name per line.";
    else if (
      new Set(travelers.map((n) => n.toLowerCase())).size < travelers.length
    )
      issue = "Use a distinct name for each traveler.";
    else if (travelers.some((n) => [...n].length > 80 || /\p{Cc}/u.test(n)))
      issue = "Use names of 80 characters or fewer without control characters.";
  }
  return (
    <EntryForm
      action={duplicate ? "Save as separate expense" : "Save expense"}
      onChange={() => setDuplicate(undefined)}
      submit={async (f) => {
        setAttempted(true);
        if (issue) return false;
        const expense = {
          name: value(f, "Expense"),
          category: value(f, "Category"),
          cents: Math.round(Number(value(f, "amount")) * 100),
          reservation_id: booking?.id,
          travelers,
        };
        // A removed, moved or previously hand-entered booking can have an
        // unlinked expense. Never merge matching names and amounts silently.
        if (booking) {
          const match = expenses.find(
            (e) =>
              !e.reservation_id &&
              e.cents === expense.cents &&
              e.name.trim().toLowerCase() === expense.name.toLowerCase(),
          );
          if (match && match !== duplicate) {
            setDuplicate(match);
            return false;
          }
        }
        return submit(expense);
      }}
    >
      {total && (
        <div className={styles.review}>
          <strong>Booking total · {total}</strong>
          <p>
            {initial
              ? "Check the amount in USD before saving."
              : "Enter what you paid in USD. Waypoint doesn’t convert currencies."}
          </p>
        </div>
      )}
      <Field label="Expense" initial={booking?.name} />
      <Field label="Category" initial={booking?.kind} />
      <Amount
        label="Amount (USD)"
        min={0.01}
        initial={initial}
        onChange={(amount) => setCents(Math.round(amount * 100))}
      />
      <label className={styles.split}>
        <input
          type="checkbox"
          checked={split}
          onChange={(e) => {
            setSplit(e.target.checked);
            setAttempted(false);
          }}
        />
        Split evenly
      </label>
      {travelers && (
        <>
          <label>
            Traveler names
            <textarea
              value={names}
              onChange={(e) => setNames(e.target.value)}
              rows={3}
              placeholder="One name per line"
              required
            />
          </label>
          {(attempted || travelers.length > 1) && (
            <ErrorMessage message={issue} />
          )}
          {!issue && cents > 0 && cents <= 99999999999 && (
            <Shares travelers={travelers} cents={cents} />
          )}
        </>
      )}
      {duplicate && (
        <div className={styles.review}>
          <strong role="alert">
            Possible duplicate · {money(duplicate.cents)}
          </strong>
          <p>
            {duplicate.name} is already in {duplicate.category}. Link this
            booking to keep the existing expense and any saved split.
          </p>
          <SplitSummary expense={duplicate} />
          <button type="button" onClick={() => submit(duplicate, true)}>
            Link existing expense
          </button>
        </div>
      )}
    </EntryForm>
  );
}
