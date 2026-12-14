"use client";
import Script from "next/script";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  authorize,
  clientId,
  discover,
  GmailSearch,
  isBookingCode,
  tripPlaces,
  sameBooking,
  kinds,
  type Booking,
} from "@/lib/gmail";
import { GmailError } from "@/lib/gmail-reader";
import { APIError, json, useAPI, useResource } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { BookingTimes, timingError } from "@/components/booking-times";
import { GmailLogo } from "@/components/booking-logos";
import { providerNames } from "@/lib/stay-providers";
import type { Trip, Organizer } from "@/lib/types";

type ReviewRow = Booking & { selected: boolean };

function mergeBooking(rows: ReviewRow[], candidate: Booking) {
  const i = rows.findIndex((r) => sameBooking(r, candidate));
  if (i < 0) {
    rows.push({ ...candidate, selected: false });
    return;
  }
  const row = rows[i];
  const preferDate =
    candidate.date && (!row.date || (row.inferred && !candidate.inferred));
  rows[i] = {
    ...row,
    details: { ...candidate.details, ...row.details },
    date: preferDate ? candidate.date : row.date,
    inferred: preferDate ? candidate.inferred : row.inferred,
    reference: row.reference || candidate.reference,
  };
}

export function Bookings({ trip }: { trip: Trip }) {
  const path = `/api/v1/trips/${trip.id}/organizer`;
  const resource = useResource<Organizer>(path);
  const [saved, setSaved] = useState<Organizer>();
  const organizer =
    saved && saved.revision >= (resource.data?.revision ?? 0)
      ? saved
      : resource.data;
  return (
    <section
      id="bookings"
      className="bookings panel"
      aria-label="Your bookings"
    >
      <GmailImport
        trip={trip}
        organizer={organizer}
        onSaved={setSaved}
        reload={resource.reload}
        error={resource.error}
        heading={<h2>Your bookings</h2>}
      >
        {organizer &&
          (!organizer.reservations.length ? (
            <p>
              Keep stays, flights and tickets together for {trip.destination}.
            </p>
          ) : (
            [...organizer.reservations]
              .sort((a, b) =>
                (a.date || "9999").localeCompare(b.date || "9999"),
              )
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
      </GmailImport>
      <Link href={`/trips/${trip.id}/organizer`}>Manage reservations →</Link>
    </section>
  );
}

export function GmailImport({
  trip,
  organizer,
  onSaved,
  reload,
  error,
  heading,
  children,
  onSaving,
}: {
  trip: Trip;
  organizer: Organizer | null;
  onSaved: (organizer: Organizer) => void;
  reload: () => void;
  onSaving?: (saving: boolean) => void;
  error?: string;
  heading: ReactNode;
  children?: ReactNode;
}) {
  const api = useAPI();
  const [open, setOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [keyword, setKeyword] = useState("");
  const [scope, setScope] = useState("trip");
  const staysOnly = scope === "stays";
  const places =
    scope === "trip" && !isBookingCode(keyword.trim())
      ? tripPlaces(trip.destination, organizer?.destinations ?? [])
      : undefined;
  const searchKey = JSON.stringify([trip.id, scope, places, keyword.trim()]);
  const [paused, setPaused] = useState<{
    key: string;
    cursor: GmailSearch;
    alreadySaved: Set<string>;
  }>();
  const [searching, setSearching] = useState(false);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const grant = useRef<{
    token: string;
    until: number;
    cache: Map<string, Booking | undefined>;
  } | null>(null);
  const scan = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      scan.current?.abort();
      grant.current = null;
    },
    [trip.id],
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

  async function search() {
    if (scan.current) return;
    const controller = new AbortController();
    scan.current = controller;
    setBusy("Looking for bookings…");
    setNotice("");
    const resume =
      paused?.key === searchKey &&
      grant.current &&
      grant.current.until > Date.now()
        ? paused
        : undefined;
    const merged: ReviewRow[] = resume ? [...rows] : [];
    if (!resume) setRows([]);
    setPaused(undefined);
    const alreadySaved = resume?.alreadySaved ?? new Set<string>();
    const cursor = resume?.cursor ?? new GmailSearch();
    let checked = cursor.completed.size;
    const summary = (showNew = true) =>
      [
        `${checked} ${checked === 1 ? "email" : "emails"} checked`,
        showNew
          ? `${merged.length} new ${merged.length === 1 ? "booking" : "bookings"}`
          : "",
        alreadySaved.size ? `${alreadySaved.size} already saved` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    try {
      if (!grant.current || grant.current.until <= Date.now()) {
        const auth = await authorize();
        if (controller.signal.aborted) return;
        setConnected(true);
        grant.current = {
          token: auth.access_token,
          until: Date.now() + (auth.expires_in - 60) * 1000,
          cache: new Map(),
        };
      }
      setSearching(true);
      for await (const batch of discover(
        grant.current.token,
        controller.signal,
        {
          keyword: keyword.trim(),
          staysOnly,
          places,
          cursor,
          saved: organizer?.reservations,
          cache: grant.current.cache,
          onPause: (seconds) =>
            setBusy(
              `Pausing for Gmail. Continuing automatically in ${seconds}s. ${summary()}.`,
            ),
        },
      )) {
        checked = batch.checked;
        for (const candidate of batch.candidates) {
          const existing = organizer?.reservations.find((saved) =>
            sameBooking(saved, candidate),
          );
          if (existing)
            alreadySaved.add(
              existing.id || existing.source_hash || candidate.source_hash!,
            );
          else mergeBooking(merged, candidate);
        }
        if (batch.candidates.length) setRows([...merged]);
        setBusy(`Searching Gmail… ${summary()}`);
      }
      setNotice(
        merged.length
          ? `${summary()}. Select the bookings you want to save.`
          : `No new travel bookings. ${summary(false)}. ${places ? "Try All bookings for nearby towns or a different property name." : "Try a provider or booking code."}`,
      );
    } catch (e) {
      const stopped = controller.signal.aborted;
      const recoverable =
        stopped ||
        (e instanceof GmailError ? e.retryable : e instanceof TypeError);
      if (recoverable && grant.current && grant.current.until > Date.now()) {
        setPaused({ key: searchKey, cursor, alreadySaved });
      } else if (!stopped) {
        setConnected(false);
        grant.current = null;
      }
      if (stopped) {
        setNotice(`Search stopped. ${summary()}.`);
      } else {
        const partial = checked ? `Search incomplete. ${summary()}. ` : "";
        setNotice(
          partial +
            (e instanceof TypeError
              ? "Couldn’t reach Gmail. Check your connection."
              : (e as Error).message),
        );
      }
    } finally {
      scan.current = null;
      setSearching(false);
      setBusy("");
    }
  }

  async function save() {
    if (!organizer || !selected.length) return;
    setBusy("Saving bookings…");
    onSaving?.(true);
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
      for (const booking of additions) {
        if (booking.kind !== "Flight") continue;
        const issue = timingError(booking.kind, booking.date, booking.details);
        if (issue) {
          setNotice(`${booking.name}. ${issue}`);
          return;
        }
        if (booking.details?.checkout === booking.date)
          booking.details = { ...booking.details, checkout: undefined };
      }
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
        `/api/v1/trips/${trip.id}/organizer`,
        json("PUT", {
          ...organizer,
          reservations: [...organizer.reservations, ...additions],
        }),
      );
      onSaved(result);
      setPaused(undefined);
      setRows([]);
      setOpen(false);
      setNotice("Saved to your trip.");
    } catch (e) {
      if (e instanceof APIError && e.status === 409) reload();
      setNotice((e as Error).message);
    } finally {
      onSaving?.(false);
      setBusy("");
    }
  }
  return (
    <>
      <div className="booking-heading">
        {heading}
        <button
          className="small secondary"
          disabled={!!busy}
          aria-expanded={open}
          onClick={() => {
            if (!open && grant.current && grant.current.until > Date.now()) {
              setOpen(true);
              void search();
              return;
            }
            setOpen(!open);
            setPaused(undefined);
            setRows([]);
            setNotice("");
          }}
        >
          {!open && <GmailLogo />}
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
                {isBookingCode(term)
                  ? "Booking codes search across all destinations."
                  : places?.length
                    ? `Look for bookings mentioning ${new Intl.ListFormat("en", { type: "disjunction" }).format(places)}, including in the email body. Choose All bookings to search everywhere.`
                    : staysOnly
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
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value);
                  }}
                >
                  <option value="trip">This trip</option>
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
                  {paused?.key === searchKey
                    ? "Resume search"
                    : connected
                      ? "Search Gmail"
                      : "Connect Gmail"}
                </button>
              </form>
              <small>
                Waypoint reads matching emails in this browser to fill in
                booking details. Selected bookings can include stay times,
                address, guests, total and a provider link.
              </small>
              {searching && (
                <button
                  className="quiet small"
                  onClick={() => scan.current?.abort()}
                >
                  Stop search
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
      {(busy || notice || error) && (
        <p role="status">{busy || notice || error}</p>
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
                          onChange={(e) => {
                            const kind = e.target.value;
                            if (kind === "Flight" || row.kind === "Flight") {
                              update({
                                kind,
                                details: {
                                  ...row.details,
                                  arrival_time: undefined,
                                  departure_time: undefined,
                                  checkout: undefined,
                                },
                              });
                            } else update({ kind });
                          }}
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
                    {row.kind === "Flight" && (
                      <BookingTimes
                        trip={trip}
                        kind={row.kind}
                        details={row.details}
                        onChange={(details) => update({ details })}
                      />
                    )}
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
      {!open && children}
    </>
  );
}
