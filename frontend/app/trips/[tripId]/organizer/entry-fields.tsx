import type { ReactNode, FormEvent } from "react";

export const value = (form: FormData, key: string) =>
  String(form.get(key) ?? "").trim();
export function Field({
  label,
  type = "text",
  optional = false,
  initial,
}: {
  label: string;
  type?: string;
  optional?: boolean;
  initial?: string;
}) {
  return (
    <label>
      {label}
      {optional && (
        <span className="optional" aria-hidden="true">
          {" "}
          (optional)
        </span>
      )}
      <input
        aria-label={label}
        name={label}
        type={type}
        defaultValue={initial}
        maxLength={label === "Address" ? 720 : 200}
        required={!optional}
      />
    </label>
  );
}
export function EntryForm({
  action,
  submit,
  onChange,
  children,
}: {
  action: string;
  submit: (form: FormData) => Promise<boolean>;
  onChange?: () => void;
  children: ReactNode;
}) {
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form onSubmit={send} onChange={onChange}>
      {children}
      <button>{action}</button>
    </form>
  );
}
export function Amount({
  label,
  min,
  initial,
  onChange,
}: {
  label: string;
  min: number;
  initial?: number;
  onChange?: (amount: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        name="amount"
        min={min}
        onChange={(e) => onChange?.(e.currentTarget.valueAsNumber)}
        defaultValue={initial}
        max="999999999.99"
        step="0.01"
        required
      />
    </label>
  );
}
