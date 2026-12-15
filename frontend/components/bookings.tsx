"use client";
import Script from "next/script";
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  authorize,
  clientId,
  discover,
  GmailSearch,
  isBookingCode,
  parseConfirmation,
  tripPlaces,
  sameBooking,
  kinds,
  type Booking,
} from "@/lib/gmail";
import { duringTrip } from "@/lib/flight-bookings";
import {
  type ReviewRow,
  collectCandidates,
  ReviewHistory,
} from "@/lib/booking-review";
import { GmailError } from "@/lib/gmail-reader";
import { APIError, json, useAPI, useResource } from "@/lib/api";
import { dateLabel } from "@/lib/dates";
import { BookingTimes, timingError } from "@/components/booking-times";
import { Icon, bookingSchedule } from "./booking-ui";
import { FlightSummary, FlightTimes } from "./flight-itinerary";
import { Modal, ErrorMessage } from "./ui";
import { BookingLogo, GmailLogo } from "@/components/booking-logos";
import { providerNames } from "@/lib/stay-providers";
import type { Trip, Organizer } from "@/lib/types";
import { confirmationText } from "@/lib/confirmation-file";
import styles from "./confirmation.module.css";
import { indexTrip, suggestTrip, type TripMatch } from "@/lib/booking-trip";

export function Bookings({ trip }: { trip: Trip }) {
  const path = `/api/v1/trips/${trip.id}/organizer`;
  const resource = useResource<Organizer>(path);
  const api = useAPI();
  const [removing, setRemoving] = useState<Organizer["reservations"][number]>();
  const [deleting, setDeleting] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [saved, setSaved] = useState<Organizer>();
  const organizer =
    saved && saved.revision >= (resource.data?.revision ?? 0)
      ? saved
      : resource.data;

  async function removeBooking() {
    if (!organizer || !removing || deleting) return;
    setDeleting(true);
    setRemoveError("");
    try {
      const reservations = organizer.reservations.filter(
        (item) => item !== removing,
      );
      setSaved(
        await api<Organizer>(
          path,
          json("PUT", {
            ...organizer,
            reservations,
            expenses: organizer.expenses.map((expense) =>
              removing.id && expense.reservation_id === removing.id
                ? { ...expense, reservation_id: undefined }
                : expense,
            ),
          }),
        ),
      );
      setRemoving(undefined);
    } catch (error) {
      if (error instanceof APIError && error.status === 409) {
        setRemoving(undefined);
        resource.reload();
      }
      setRemoveError((error as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      id="bookings"
      className={`bookings panel ${styles.overview}`}
      aria-label="Your bookings"
    >
      <header className={styles.header}>
        <h2>Your bookings</h2>
        <Link
          className={styles.manage}
          href={`/trips/${trip.id}/organizer`}
          aria-label="Manage reservations"
        >
          <span>
            Manage<span className={styles.fullLabel}> reservations</span>
          </span>
          <Icon name="arrow" />
        </Link>
      </header>
      <GmailImport
        trip={trip}
        organizer={organizer}
        onSaved={setSaved}
        reload={resource.reload}
        error={resource.error}
      >
        {organizer &&
          [...organizer.reservations]
            .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
            .map((r, i) => {
              const { stay, dates, startTime, endDate, endTime } =
                bookingSchedule(r);
              const segments = r.kind === "Flight" && r.details?.segments;
              const checkout = endDate ? dateLabel(endDate) : dates.endLabel;
              const title =
                stay && r.source_hash && r.date ? dates.title : r.name;
              return (
                <div className="booking-row" key={r.id ?? i}>
                  <div className="booking-symbol">
                    <BookingLogo booking={r} />
                  </div>
                  <div className="booking-summary">
                    <strong>{title}</strong>
                    {r.status === "cancelled" && (
                      <span className={styles.warning}>Cancelled</span>
                    )}
                    {segments && segments.length ? (
                      <FlightSummary
                        segments={segments}
                        provider={r.details?.provider}
                      />
                    ) : (
                      <div>
                        {r.details?.provider || r.kind}
                        {r.date && (
                          <>
                            {" "}
                            ·{" "}
                            <time dateTime={r.date}>
                              {dateLabel(r.date)}
                              {stay && startTime && ` at ${startTime}`}
                              {r.inferred && " (estimated year)"}
                            </time>
                          </>
                        )}
                      </div>
                    )}
                    {stay && (checkout || endTime) && (
                      <div>
                        Check-out ·{" "}
                        {endDate ? (
                          <time dateTime={endDate}>{checkout}</time>
                        ) : (
                          checkout
                        )}
                        {checkout && endTime && " at "}
                        {endTime}
                      </div>
                    )}
                  </div>
                  <div className="actions">
                    {r.id && (
                      <Link href={`/trips/${trip.id}/bookings/${r.id}`}>
                        View details <Icon name="next" />
                      </Link>
                    )}
                    <button
                      type="button"
                      className="quiet danger booking-remove"
                      title="Remove from trip"
                      aria-label={`Remove ${title} from trip`}
                      onClick={() => {
                        setRemoveError("");
                        setRemoving(r);
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
              );
            })}
      </GmailImport>
      {removing ? (
        <Modal
          title="Remove booking?"
          onClose={() => {
            if (!deleting) setRemoving(undefined);
          }}
        >
          <p style={{ overflowWrap: "anywhere" }}>
            <strong>{removing.name}</strong>
            {removing.date && ` · ${dateLabel(removing.date)}`}
          </p>
          <p>
            This removes the booking from this trip in Waypoint. It won’t cancel
            your reservation or delete any email.
          </p>
          <ErrorMessage message={removeError} />
          <div className="actions end">
            <button
              className="secondary"
              disabled={deleting}
              onClick={() => setRemoving(undefined)}
            >
              Keep booking
            </button>
            <button
              className="danger-fill"
              disabled={deleting}
              onClick={removeBooking}
            >
              {deleting ? "Removing…" : "Remove booking"}
            </button>
          </div>
        </Modal>
      ) : (
        <ErrorMessage message={removeError} />
      )}
    </section>
  );
}

function placeList(places: string[]) {
  // Keep short aliases in the query without repeating them in the hint.
  const names = places.filter(
    (name) => !places.some((other) => other.startsWith(name + " ")),
  );
  return new Intl.ListFormat("en", { type: "disjunction" }).format(names);
}

const identityClient = "https://accounts.google.com/gsi/client";
const identityFailure = "waypoint:gsi-load-failed";

function ImportOption({
  ref,
  label,
  description,
  icon,
  disabled,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  description: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  const hint = useId();
  return (
    <button
      ref={ref}
      type="button"
      className={styles.option}
      disabled={disabled}
      aria-label={label}
      aria-describedby={hint}
      onClick={onClick}
    >
      <span className={styles.symbol}>{icon}</span>
      <span>
        <strong>{label}</strong>
        <small id={hint}>{description}</small>
      </span>
      <Icon name="next" />
    </button>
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
  heading?: ReactNode;
  children?: ReactNode;
}) {
  const api = useAPI();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"local" | "gmail">();
  const local = method === "local";
  const [pasted, setPasted] = useState("");
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [script, setScript] = useState(identityClient);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [keyword, setKeyword] = useState("");
  const [scope, setScope] = useState("trip");
  const staysOnly = scope === "stays";
  const flightsOnly = scope === "flights";
  const places =
    scope === "trip" && !isBookingCode(keyword.trim())
      ? tripPlaces(trip.destination, organizer?.destinations ?? [])
      : undefined;
  const searchKey = JSON.stringify([trip.id, scope, places, keyword.trim()]);
  const [paused, setPaused] = useState<{
    key: string;
    cursor: GmailSearch;
    history: ReviewHistory;
  }>();
  const [searching, setSearching] = useState(false);
  const [tripIndex, setTripIndex] = useState<TripMatch[]>([]);
  const [costTrip, setCostTrip] = useState<Trip>();
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const grant = useRef<{
    token: string;
    until: number;
    cache: Map<string, Booking[]>;
  } | null>(null);
  const scan = useRef<AbortController | null>(null);
  const review = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const modeTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!open) {
      // Restore keyboard focus when the chosen import button reappears.
      trigger.current?.focus();
      return;
    }
    modeTitle.current?.focus({ preventScroll: true });
    // Reveal the whole newly opened form above the fixed mobile navigation.
    if (window.matchMedia("(max-width: 680px)").matches) {
      review.current?.scrollIntoView({ block: "nearest" });
    }
  }, [open]);
  useEffect(
    () => () => {
      scan.current?.abort();
      grant.current = null;
    },
    [trip.id],
  );
  const pending = rows.filter(
    (row) =>
      !!row.before ||
      !organizer?.reservations.some((r) => r.source_hash === row.source_hash),
  );
  const selected = pending.filter((row) => row.selected);
  const updating = selected.some((row) => row.before);
  const reviewing = pending.length > 0 && !searching;
  useEffect(() => {
    if (!reviewing) return;
    const abort = new AbortController();
    async function load() {
      const index: TripMatch[] = [];
      for (let offset = 0; ; offset += 50) {
        const page = await api<Trip[]>("/api/v1/trips?offset=" + offset, {
          signal: abort.signal,
        });
        const own = page.filter((t) => t.role === "owner");
        index.push(
          ...(await Promise.all(
            own.map((t) =>
              indexTrip(t, t.id === trip.id ? organizer?.destinations : []),
            ),
          )),
        );
        if (page.length < 50) break;
      }
      if (!abort.signal.aborted) setTripIndex(index);
    }
    // Trip suggestions are optional. Never block review on a failed lookup.
    void load().catch(() => {
      if (!abort.signal.aborted) setTripIndex([]);
    });
    return () => abort.abort();
  }, [reviewing, api, trip.id, organizer?.destinations]);
  const alternate =
    !updating && selected.length === 1
      ? suggestTrip(selected[0], tripIndex)
      : undefined;
  const term = keyword.trim().toLowerCase();
  const suggestions =
    staysOnly && term.length >= 2
      ? providerNames
          .filter((name) => name.toLowerCase().includes(term))
          .slice(0, 8)
      : [];

  async function reviewConfirmation(file?: File) {
    if (busy || !organizer) return;
    setBusy("Reading confirmation…");
    setNotice("");
    setRows([]);
    try {
      const text = file ? await confirmationText(file) : pasted;
      const candidates = await parseConfirmation(text, file ? "file" : "paste");
      const merged: ReviewRow[] = [];
      const history = new ReviewHistory();
      collectCandidates(merged, organizer.reservations, candidates, history);
      setRows(merged);
      if (merged.length) {
        setPasted("");
        setNotice(
          [
            "Check the details and select the bookings you want to save.",
            history.advisory,
          ]
            .filter(Boolean)
            .join(" "),
        );
      } else
        setNotice(
          history.advisory ||
            (history.saved.size
              ? "This booking is already saved."
              : "No booking found. Include the confirmation code, itinerary or check-in dates."),
        );
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy("");
    }
  }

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
    const history = resume?.history ?? new ReviewHistory();
    const cursor = resume?.cursor ?? new GmailSearch();
    let checked = cursor.completed.size;
    const summary = (showNew = true) =>
      [
        `${checked} ${checked === 1 ? "email" : "emails"} checked`,
        showNew
          ? merged.some((r) => r.before)
            ? `${merged.length} to review`
            : `${merged.length} new ${merged.length === 1 ? "booking" : "bookings"}`
          : "",
        history.saved.size ? `${history.saved.size} already saved` : "",
        history.advisory,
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
          flightsOnly,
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
        collectCandidates(
          merged,
          organizer?.reservations ?? [],
          batch.candidates,
          history,
        );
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
        setPaused({ key: searchKey, cursor, history });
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

  async function save(destination = trip) {
    if (!organizer || !selected.length || busy) return;
    const elsewhere = destination.id !== trip.id;
    if (elsewhere && (updating || destination.id !== alternate?.id)) return;
    setBusy("Saving bookings…");
    onSaving?.(true);
    try {
      const replacements = new Map<string, Booking>();
      for (const { before, date, details, status } of selected) {
        if (!before?.id) continue;
        const saved = organizer.reservations.find((b) => b.id === before.id);
        if (JSON.stringify(saved) !== JSON.stringify(before)) {
          setNotice(
            "This booking changed during review. Check the latest version and search again.",
          );
          return;
        }
        replacements.set(before.id, { ...before, date, details, status });
      }
      const additions = selected
        .filter((r) => !r.before)
        .map(
          ({
            name,
            kind,
            date,
            reference,
            source_hash,
            source,
            inferred,
            details,
          }) => ({
            details,
            source,
            inferred,
            name: name.trim(),
            kind,
            date,
            reference: reference.trim(),
            source_hash,
          }),
        );
      for (const booking of additions) {
        if (booking.kind !== "Flight" || booking.details?.segments?.length)
          continue;
        const issue = timingError(booking.kind, booking.date, booking.details);
        if (issue) {
          setNotice(`${booking.name}. ${issue}`);
          return;
        }
        if (booking.details?.checkout === booking.date)
          booking.details = { ...booking.details, checkout: undefined };
      }
      const path = `/api/v1/trips/${destination.id}/organizer`;
      const target = elsewhere ? await api<Organizer>(path) : organizer;
      if (
        additions.some((booking, i) =>
          [...target.reservations, ...additions.slice(0, i)].some((existing) =>
            sameBooking(existing, booking),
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
          ...target,
          reservations: [
            ...target.reservations.map((b) =>
              b.id && replacements.has(b.id) ? replacements.get(b.id)! : b,
            ),
            ...additions,
          ],
        }),
      );
      if (!elsewhere) onSaved(result);
      setCostTrip(
        additions.some((item) => item.details?.total) ? destination : undefined,
      );
      setPaused(undefined);
      const remaining = elsewhere
        ? pending.filter((row) => row !== selected[0])
        : [];
      setRows(remaining);
      setOpen(!!remaining.length);
      setPasted("");
      setNotice(
        elsewhere
          ? "Saved to " + destination.name + "."
          : updating
            ? "Booking changes saved. Check your itinerary for conflicts."
            : "Saved to your trip.",
      );
    } catch (e) {
      if (!elsewhere && e instanceof APIError && e.status === 409) reload();
      setNotice((e as Error).message);
    } finally {
      onSaving?.(false);
      setBusy("");
    }
  }
  function showImport(method: "gmail" | "local") {
    setMethod(method);
    setOpen(true);
    setNotice("");
    setRows([]);
    setPaused(undefined);
    if (method === "local") return;
    if (grant.current && grant.current.until > Date.now()) {
      void search();
      return;
    }
    // WebKit can reuse a failed script load even after a reload.
    // Only change the URL on an explicit retry after a failure.
    if (!ready) {
      try {
        if (sessionStorage.getItem(identityFailure))
          setScript(identityClient + "?retry=" + Date.now());
      } catch {
        // Storage may be disabled. The default URL still works.
      }
    }
  }

  function closeImport() {
    setOpen(false);
    setPasted("");
    setPaused(undefined);
    setRows([]);
    setNotice("");
  }

  const disabled = !organizer || !!busy;
  return (
    <>
      {!heading && !open ? (
        <>
          {organizer && !organizer.reservations.length && (
            <p className={styles.intro}>
              Add flights, stays and tickets for {trip.destination}.
            </p>
          )}
          <div className={styles.options}>
            <ImportOption
              ref={method === "gmail" ? trigger : null}
              label="Import from Gmail"
              description="Find confirmations in your inbox"
              icon={<GmailLogo />}
              disabled={disabled}
              onClick={() => showImport("gmail")}
            />
            <ImportOption
              ref={local ? trigger : null}
              label="Paste or upload"
              description="Email text, PDF or screenshot"
              icon={<Icon name="upload" />}
              disabled={disabled}
              onClick={() => showImport("local")}
            />
          </div>
        </>
      ) : (
        <div className="booking-heading">
          {heading ?? (
            <h3 ref={modeTitle} tabIndex={-1} className={styles.mode}>
              {local ? <Icon name="upload" /> : <GmailLogo />}
              {local ? "Add a confirmation" : "Gmail import"}
            </h3>
          )}
          {open ? (
            <button
              type="button"
              className="gmail-close"
              aria-label="Close"
              disabled={!!busy}
              onClick={closeImport}
            >
              <svg
                aria-hidden="true"
                width="19"
                height="19"
                viewBox="0 0 24 24"
              >
                <path
                  d="m6 6 12 12M6 18 18 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : (
            <>
              <button
                ref={local ? trigger : null}
                type="button"
                className="small secondary"
                disabled={disabled}
                onClick={() => showImport("local")}
              >
                Paste or upload
              </button>
              <button
                ref={method === "gmail" ? trigger : null}
                type="button"
                className="small secondary"
                disabled={disabled}
                onClick={() => showImport("gmail")}
              >
                <GmailLogo /> Import from Gmail
              </button>
            </>
          )}
        </div>
      )}
      {open && (
        <div className="booking-review" ref={review}>
          {local ? (
            <div className={styles.input}>
              <label>
                Paste confirmation
                <textarea
                  rows={4}
                  maxLength={250000}
                  value={pasted}
                  placeholder="Paste your booking email or flight itinerary"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={!!busy}
                  onChange={(e) => {
                    setPasted(e.target.value);
                    setRows([]);
                    setNotice("");
                  }}
                />
              </label>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="small"
                  disabled={!pasted.trim() || !!busy}
                  onClick={() => void reviewConfirmation()}
                >
                  Review confirmation
                </button>
                <label className={styles.upload}>
                  Upload PDF or screenshot
                  <input
                    type="file"
                    aria-label="Upload PDF or screenshot"
                    accept="application/pdf,image/png,image/jpeg"
                    disabled={!!busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void reviewConfirmation(file);
                    }}
                  />
                </label>
              </div>
              <small>
                Processed in this browser. Only selected booking details are
                saved. PDF, PNG or JPEG up to 10 MB. English text recognition
                for images and scans.
              </small>
            </div>
          ) : clientId ? (
            <>
              <Script
                src={script}
                onReady={() => {
                  setReady(true);
                  try {
                    sessionStorage.removeItem(identityFailure);
                  } catch {}
                }}
                onError={() => {
                  try {
                    sessionStorage.setItem(identityFailure, "1");
                  } catch {}
                  setNotice(
                    "Google sign-in couldn’t load. Refresh to try again.",
                  );
                }}
              />
              <p className="gmail-scope">
                {isBookingCode(term)
                  ? "Booking codes search all trips."
                  : places?.length
                    ? `Find bookings for ${placeList(places)}.`
                    : staysOnly
                      ? "Find stays across all trips."
                      : flightsOnly
                        ? "Find flights across all trips."
                        : "Find bookings across all trips."}
              </p>
              <form
                className="gmail-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search();
                }}
              >
                <div className="gmail-query">
                  <svg
                    aria-hidden="true"
                    width="19"
                    height="19"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <circle cx="10" cy="10" r="7" />
                    <path d="m15 15 6 6" />
                  </svg>
                  <input
                    type="search"
                    aria-label="Search Gmail"
                    list={staysOnly ? "stay-providers" : undefined}
                    disabled={!!busy}
                    placeholder={
                      flightsOnly
                        ? "Airline, airport or booking code"
                        : "Place, provider or code"
                    }
                    maxLength={160}
                    value={keyword}
                    onChange={(e) => {
                      setKeyword(e.target.value);
                    }}
                  />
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
                    <option value="flights">Flights</option>
                  </select>
                </div>
                {staysOnly && (
                  <datalist id="stay-providers">
                    {suggestions.map((provider) => (
                      <option key={provider} value={provider} />
                    ))}
                  </datalist>
                )}
                <button disabled={!ready || !!busy || !organizer}>
                  {!connected && <GmailLogo />}
                  {paused?.key === searchKey
                    ? "Resume search"
                    : connected
                      ? "Search Gmail"
                      : "Connect Gmail"}
                </button>
              </form>
              <small className="gmail-privacy">
                <svg
                  aria-hidden="true"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="5" y="10" width="14" height="11" rx="2" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                </svg>
                Read-only Gmail access in this browser. Only bookings you select
                are saved.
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
      {!open && notice && costTrip && children && (
        <Link href={`/trips/${costTrip.id}/organizer#reservations-heading`}>
          Review booking costs in Organizer →
        </Link>
      )}
      {pending.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {pending.map((row) => {
            const suggestion = row.before
              ? undefined
              : suggestTrip(row, tripIndex);
            const segments =
              row.kind === "Flight" ? row.details?.segments : undefined;
            const update = (patch: Partial<typeof row>) =>
              setRows((old) =>
                old.map((r) => (r === row ? { ...r, ...patch } : r)),
              );
            return (
              <fieldset
                key={row.before?.id || row.source_hash}
                disabled={!!busy}
              >
                {row.before && (
                  <div className={styles.change}>
                    <strong>
                      {row.status === "cancelled"
                        ? "Cancellation notice"
                        : "Schedule change"}
                    </strong>
                    <small>
                      {row.before.reference} ·{" "}
                      {row.status === "cancelled"
                        ? "Marks this whole booking as cancelled in Waypoint. Check for a refund separately. Recorded expenses stay in your budget."
                        : "Review the new schedule below. Your planned activities won’t move."}
                    </small>
                    {!row.status && (
                      <div>
                        Previously
                        {row.before.details?.segments?.length ? (
                          <FlightSummary
                            segments={row.before.details.segments}
                          />
                        ) : (
                          <span>
                            {" "}
                            ·{" "}
                            {[
                              row.before.date,
                              row.before.details?.arrival_time,
                              row.before.details?.checkout,
                              row.before.details?.departure_time,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <label className="gmail-match">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(e) => update({ selected: e.target.checked })}
                  />{" "}
                  <BookingLogo booking={row} />
                  <span>{row.name}</span>
                  <small>
                    {segments && segments.length ? (
                      <>
                        <FlightSummary
                          segments={segments}
                          provider={row.details?.provider}
                        />
                        {duringTrip(segments, trip.start_date, trip.end_date)
                          ? "Matches trip dates"
                          : segments.every(
                                (s) => s.departure_date && s.arrival_date,
                              )
                            ? "Outside trip dates"
                            : null}
                      </>
                    ) : row.kind === "Flight" && !row.date ? (
                      "Schedule unavailable. Check the original ticket before importing."
                    ) : (
                      <>
                        {row.details?.provider || row.kind}
                        {row.date && " · " + dateLabel(row.date)}
                        {row.inferred && " (estimated year)"}
                      </>
                    )}
                  </small>
                </label>
                {suggestion && suggestion.id !== trip.id && (
                  <small className={styles.detail}>
                    Suggested trip · <strong>{suggestion.name}</strong> ·{" "}
                    {dateLabel(suggestion.start_date)}
                  </small>
                )}
                {row.details?.passengers?.length && (
                  <small className={styles.detail}>
                    {row.details.passengers.join(", ")}
                  </small>
                )}
                {!segments?.length && row.details && (
                  <small className={styles.detail}>
                    {[
                      row.details.arrival_time,
                      row.details.checkout,
                      row.details.departure_time,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
                {row.details?.total && (
                  <small className={styles.detail}>
                    Total · {row.details.total}
                  </small>
                )}
                {!local &&
                  row.kind === "Flight" &&
                  !segments?.length &&
                  !row.before &&
                  !row.date &&
                  row.reference && (
                    <a
                      className="text-link"
                      href={
                        "https://mail.google.com/mail/u/0/#search/" +
                        encodeURIComponent(row.reference)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Find ticket in Gmail ↗
                    </a>
                  )}
                {row.selected && !row.before && (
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
                                  segments: undefined,
                                  passengers: undefined,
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
                      {!(segments && segments.length) && (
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
                      )}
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
                    {segments && segments.length ? (
                      <FlightTimes
                        segments={segments}
                        onChange={(legs) =>
                          update({
                            details: { ...row.details, segments: legs },
                            date: legs[0].departure_date || "",
                            inferred: false,
                          })
                        }
                      />
                    ) : (
                      row.kind === "Flight" && (
                        <BookingTimes
                          trip={trip}
                          kind={row.kind}
                          details={row.details}
                          onChange={(details) => update({ details })}
                        />
                      )
                    )}
                  </details>
                )}
              </fieldset>
            );
          })}
          <p>
            Saving to <strong>{trip.name}</strong>
          </p>
          <div className={styles.actions}>
            <button disabled={!selected.length || !!busy}>
              {updating ? "Apply selected changes" : "Import selected"} (
              {selected.length})
            </button>
            {alternate && alternate.id !== trip.id && (
              <button
                type="button"
                className="secondary"
                disabled={!!busy}
                onClick={() => void save(alternate)}
              >
                Save to {alternate.name}
              </button>
            )}
          </div>
        </form>
      )}
      {!open && children}
    </>
  );
}
