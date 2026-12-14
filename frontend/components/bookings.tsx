"use client";
import Script from "next/script";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  authorize,
  clientId,
  discover,
  sameBooking,
  kinds,
  type Booking,
} from "@/lib/gmail";
import { APIError, json, useAPI, useResource } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { providerNames } from "@/lib/stay-providers";
import type { Trip, Organizer } from "@/lib/types";

export function Bookings({ trip }: { trip: Trip }) {
  const path = `/api/v1/trips/${trip.id}/organizer`;
  const api = useAPI();
  const resource = useResource<Organizer>(path);
  const [saved, setSaved] = useState<Organizer>();
  const organizer =
    saved && saved.revision >= (resource.data?.revision ?? 0)
      ? saved
      : resource.data;
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [keyword, setKeyword] = useState("");
  const [staysOnly, setStaysOnly] = useState(false);
  const [nextPage, setNextPage] = useState<string>();
  const [rows, setRows] = useState<
    (Booking & { selected: boolean; original: Booking })[]
  >([]);
  const grant = useRef<{ token: string; until: number } | null>(null);
  const scan = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      scan.current?.abort();
      grant.current = null;
    },
    [],
  );
  const pending = rows.filter(
    (row) =>
      !organizer?.reservations.some((r) => r.source_hash === row.source_hash),
  );
  const selected = pending.filter((row) => row.selected);
  const term = keyword.trim().toLowerCase();
  const suggestions =
    staysOnly && term.length >= 2
      ? providerNames
          .filter((name) => name.toLowerCase().includes(term))
          .slice(0, 8)
      : [];

  async function search(pageToken?: string) {
    const controller = new AbortController();
    scan.current = controller;
    setBusy("Looking for bookings…");
    setNotice("");
    if (!pageToken) {
      setRows([]);
      setNextPage(undefined);
    }
    try {
      if (!grant.current || grant.current.until <= Date.now()) {
        const auth = await authorize();
        if (controller.signal.aborted) return;
        setConnected(true);
        grant.current = {
          token: auth.access_token,
          until: Date.now() + (auth.expires_in - 60) * 1000,
        };
      }
      const results = await discover(grant.current.token, controller.signal, {
        keyword: keyword.trim(),
        staysOnly,
        pageToken,
      });
      setNextPage(results.nextPageToken);
      const merged = pageToken ? [...rows] : [];
      let changed = false;
      for (const candidate of results.candidates) {
        if (
          organizer?.reservations.some((saved) => sameBooking(saved, candidate))
        )
          continue;
        const index = merged.findIndex((row) =>
          sameBooking(row.original, candidate),
        );
        if (index < 0) {
          merged.push({ ...candidate, original: candidate, selected: false });
          changed = true;
          continue;
        }
        const row = merged[index];
        if (candidate.details)
          merged[index] = {
            ...row,
            details: { ...candidate.details, ...row.details },
          };
        // Fill gaps from a second confirmation without replacing user edits.
        const preferDate =
          candidate.date &&
          (!row.date || (row.inferred && !candidate.inferred));
        if (
          !row.selected &&
          (preferDate || (!row.reference && candidate.reference))
        ) {
          const original = {
            ...row.original,
            date: preferDate ? candidate.date : row.original.date,
            inferred: preferDate ? candidate.inferred : row.original.inferred,
            reference: row.original.reference || candidate.reference,
          };
          merged[index] = {
            ...merged[index],
            original,
            date: original.date,
            inferred: original.inferred,
            reference: row.reference || candidate.reference,
          };
          changed = true;
        }
      }
      setRows(merged);
      setNotice(
        changed
          ? "Select the bookings you want to save."
          : "No new travel bookings on this page. Try a different search or check older emails.",
      );
    } catch (e) {
      setConnected(false);
      grant.current = null;
      if (!controller.signal.aborted) setNotice((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!organizer || !selected.length) return;
    setBusy("Saving bookings…");
    try {
      const additions = selected.map(
        ({ name, kind, date, reference, source_hash, inferred, details }) => ({
          details,
          inferred,
          name: name.trim(),
          kind,
          date,
          reference: reference.trim(),
          source_hash,
        }),
      );
      if (
        additions.some((booking, i) =>
          [...organizer.reservations, ...additions.slice(0, i)].some(
            (existing) => sameBooking(existing, booking),
          ),
        )
      ) {
        setNotice(
          "This booking is already saved or selected twice. Check the confirmation references.",
        );
        return;
      }
      const result = await api<Organizer>(
        path,
        json("PUT", {
          ...organizer,
          reservations: [...organizer.reservations, ...additions],
        }),
      );
      setSaved(result);
      setRows([]);
      setOpen(false);
      setNotice("Saved to your trip.");
    } catch (e) {
      if (e instanceof APIError && e.status === 409) resource.reload();
      setNotice((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <section
      id="bookings"
      className="bookings panel"
      aria-label="Your bookings"
    >
      <div className="booking-heading">
        <h2>Your bookings</h2>
        <button
          className="small"
          disabled={!!busy}
          aria-expanded={open}
          onClick={() => {
            if (!open && grant.current && grant.current.until > Date.now()) {
              setOpen(true);
              void search();
              return;
            }
            setOpen(!open);
            setNextPage(undefined);
            setRows([]);
            setNotice("");
          }}
        >
          {open ? "Close" : "Import from Gmail"}
        </button>
      </div>
      {open && (
        <div className="booking-review">
          {clientId ? (
            <>
              <Script
                src="https://accounts.google.com/gsi/client"
                onReady={() => setReady(true)}
                onError={() =>
                  setNotice(
                    "Google sign-in couldn’t load. Refresh to try again.",
                  )
                }
              />
              <p>
                {staysOnly
                  ? "Find stays booked directly, through a travel portal or with rewards. Type a provider name or leave the search blank."
                  : "Search for a confirmation or leave the search blank to find bookings across all trips."}
              </p>
              <form
                className="gmail-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search();
                }}
              >
                <select
                  aria-label="Booking search"
                  disabled={!!busy}
                  value={staysOnly ? "stays" : "all"}
                  onChange={(e) => {
                    setStaysOnly(e.target.value === "stays");
                    setNextPage(undefined);
                  }}
                >
                  <option value="all">All bookings</option>
                  <option value="stays">Stays</option>
                </select>
                <input
                  type="search"
                  aria-label="Search Gmail"
                  list={staysOnly ? "stay-providers" : undefined}
                  disabled={!!busy}
                  placeholder="Destination, provider or booking code"
                  maxLength={160}
                  value={keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    setNextPage(undefined);
                  }}
                />
                {staysOnly && (
                  <datalist id="stay-providers">
                    {suggestions.map((provider) => (
                      <option key={provider} value={provider} />
                    ))}
                  </datalist>
                )}
                <button disabled={!ready || !!busy || !organizer}>
                  {connected ? "Search Gmail" : "Connect Gmail"}
                </button>
              </form>
              <small>
                Waypoint reads matching emails in this browser to fill in
                booking details. Selected bookings can include stay times,
                address, guests, total and a provider link.
              </small>
              {nextPage && (
                <button
                  className="quiet small"
                  disabled={!!busy}
                  onClick={() => void search(nextPage)}
                >
                  Show older emails
                </button>
              )}
            </>
          ) : (
            <p>
              Gmail import hasn’t been configured yet. You can still add
              reservations in the Organizer.
            </p>
          )}
        </div>
      )}
      {(busy || notice || resource.error) && (
        <p role="status">{busy || notice || resource.error}</p>
      )}
      {pending.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {pending.map((row) => {
            const update = (patch: Partial<typeof row>) =>
              setRows((old) =>
                old.map((r) =>
                  r.source_hash === row.source_hash ? { ...r, ...patch } : r,
                ),
              );
            return (
              <fieldset key={row.source_hash} disabled={!!busy}>
                <label className="gmail-match">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(e) => update({ selected: e.target.checked })}
                  />{" "}
                  <span>{row.name}</span>
                  <small>
                    {row.details?.provider || row.kind}
                    {row.date && " · " + dateLabel(row.date)}
                    {row.inferred && " (estimated year)"}
                  </small>
                </label>
                {row.selected && (
                  <details className="booking-edit">
                    <summary>Edit details</summary>
                    <div className="booking-fields">
                      <label>
                        Booking name
                        <input
                          required
                          maxLength={120}
                          value={row.name}
                          onChange={(e) => update({ name: e.target.value })}
                        />
                      </label>
                      <label>
                        Type
                        <select
                          value={row.kind}
                          onChange={(e) => update({ kind: e.target.value })}
                        >
                          {kinds.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Date
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) =>
                            update({ date: e.target.value, inferred: false })
                          }
                        />
                      </label>
                      <label>
                        Confirmation reference
                        <input
                          maxLength={120}
                          value={row.reference}
                          onChange={(e) =>
                            update({ reference: e.target.value })
                          }
                        />
                      </label>
                    </div>
                  </details>
                )}
              </fieldset>
            );
          })}
          <button disabled={!selected.length || !!busy}>
            Import selected ({selected.length})
          </button>
        </form>
      )}
      {organizer &&
        !open &&
        (!organizer.reservations.length ? (
          <p>
            Keep stays, flights and tickets together for {trip.destination}.
          </p>
        ) : (
          [...organizer.reservations]
            .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
            .map((r, i) => (
              <div className="booking-row" key={r.id ?? i}>
                <span>{r.details?.provider || r.kind}</span>
                <strong>{r.name}</strong>
                {r.date && (
                  <time dateTime={r.date}>
                    {dateLabel(r.date)}
                    {r.inferred && " (estimated year)"}
                  </time>
                )}
                {r.id && (
                  <Link href={`/trips/${trip.id}/bookings/${r.id}`}>
                    View details →
                  </Link>
                )}
              </div>
            ))
        ))}
      <Link href={`/trips/${trip.id}/organizer`}>Manage reservations →</Link>
    </section>
  );
}
