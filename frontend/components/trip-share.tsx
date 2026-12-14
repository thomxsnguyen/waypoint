"use client";

import { useRef, useState } from "react";
import { json, useAPI, useResource } from "@/lib/api";
import type { Trip } from "@/lib/types";
import { ErrorMessage, Modal } from "./ui";
import styles from "./trip-share.module.css";

type Role = "editor" | "viewer";
type Invite = { id: string; role: Role; expires_at: string };
type Sharing = {
  members: { user_id: string; display_name: string; role: Role }[];
  invites: Invite[];
};

function RolePicker({
  label,
  role,
  disabled,
  onChange,
}: {
  label: string;
  role: Role;
  disabled: boolean;
  onChange: (role: Role) => void;
}) {
  return (
    <select
      aria-label={label}
      value={role}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as Role)}
    >
      <option value="editor">Editor</option>
      <option value="viewer">Viewer</option>
    </select>
  );
}

export function TripShare({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={styles.share}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        >
          <circle cx="9" cy="7" r="4" />
          <path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2M19 7v6m-3-3h6" />
        </svg>
        Share
      </button>
      {open && (
        <Modal title="Share trip" onClose={() => setOpen(false)}>
          <SharingPanel key={trip.id} trip={trip} />
        </Modal>
      )}
    </>
  );
}

function SharingPanel({ trip }: { trip: Trip }) {
  const api = useAPI();
  const base = `/api/v1/trips/${trip.id}`;
  const { data, loading, error, reload } = useResource<Sharing>(
    base + "/sharing",
    String(trip.live_revision),
  );
  const [role, setRole] = useState<Role>("editor");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  // Only retain the new link while this dialog is open. The server lists
  // outstanding invitations without disclosing their secret tokens.
  const [created, setCreated] = useState<{ id: string; url: string }>();
  const current = data?.invites.find((invite) => invite.id === created?.id);

  async function change(path: string, request: RequestInit, success: string) {
    setProblem("");
    setNotice("");
    setBusy(true);
    try {
      const result = await api<(Invite & { token: string }) | undefined>(
        base + path,
        request,
      );
      if (result) {
        setCreated({
          id: result.id,
          url: `${window.location.origin}/trips/join#${result.token}`,
        });
      }
      setNotice(success);
      reload();
    } catch (e) {
      setProblem((e as Error).message);
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.panel}>
      <div className={styles.invite}>
        <h3>{trip.name}</h3>
        {current && created ? (
          <>
            <p>
              Only the first person to sign in and join gets {current.role}{" "}
              access. Copy this link before closing.
            </p>
            <InvitationLink url={created.url} />
            <button
              className={styles.more}
              onClick={() => {
                setCreated(undefined);
                setNotice("");
              }}
            >
              Invite another person
            </button>
          </>
        ) : (
          <>
            <p>
              {role === "editor"
                ? "Editors can add places and change your itinerary."
                : "Viewers can see your itinerary and saved places."}{" "}
              Your Organizer stays private.
            </p>
            <div className={styles.row}>
              <RolePicker
                label="Invite as"
                role={role}
                disabled={busy}
                onChange={setRole}
              />
              <button
                disabled={busy || !data}
                onClick={() => change("/invites", json("POST", { role }), "")}
              >
                Create link
              </button>
            </div>
            <small>
              Valid for 7 days. The first signed-in person to join gets access.
            </small>
          </>
        )}
      </div>
      <div role="status" className={styles.notice}>
        {busy ? "Saving…" : notice}
      </div>
      <ErrorMessage message={problem} />
      <ErrorMessage message={error} retry={reload} />
      {loading && <p role="status">Loading people…</p>}
      {data && (
        <>
          <h3>People with access</h3>
          {data.members.length > 0 && (
            <small>Guests choose their own display names.</small>
          )}
          <div className={styles.person}>
            <span className={styles.avatar} aria-hidden="true">
              Y
            </span>
            <strong>You</strong>
            <span className="muted">Owner</span>
          </div>
          {data.members.map(({ user_id, display_name, role }) => (
            <div key={user_id} className={styles.person}>
              <span className={styles.avatar} aria-hidden="true">
                {Array.from(display_name)[0]?.toUpperCase()}
              </span>
              <strong>{display_name}</strong>
              <RolePicker
                label={`Role for ${display_name}`}
                role={role}
                disabled={busy}
                onChange={(next) =>
                  change(
                    `/members/${user_id}`,
                    json("PATCH", { role: next }),
                    "Access updated.",
                  )
                }
              />
              <button
                className={styles.remove}
                disabled={busy}
                aria-label={`Remove ${display_name}`}
                onClick={() =>
                  change(
                    `/members/${user_id}`,
                    json("DELETE"),
                    "Access removed.",
                  )
                }
              >
                Remove
              </button>
            </div>
          ))}
          {data.invites.length > 0 && <h3>Pending links</h3>}
          {data.invites.map((invite) => (
            <div key={invite.id} className={styles.person}>
              <div>
                <strong>
                  {invite.role === "editor" ? "Editor" : "Viewer"} link
                </strong>
                <small>
                  Expires{" "}
                  {new Date(invite.expires_at).toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </small>
              </div>
              <button
                className={styles.remove}
                disabled={busy}
                onClick={() =>
                  change(
                    `/invites/${invite.id}`,
                    json("DELETE"),
                    "Link revoked.",
                  )
                }
              >
                Revoke link
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function InvitationLink({ url }: { url: string }) {
  const link = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("Invitation link created.");
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied. Send it directly to your travel companion.");
    } catch {
      link.current?.focus();
      link.current?.select();
      setMessage("Copy the selected link to share it.");
    }
  }
  return (
    <>
      <div className={styles.row}>
        <input
          aria-label="Invitation link"
          ref={link}
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
        <button onClick={copyLink}>Copy link</button>
      </div>
      <small role="status">{message}</small>
    </>
  );
}
