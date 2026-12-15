"use client";
import {
  createContext,
  useContext,
  useCallback,
  useState,
  useEffect,
} from "react";
export type Request = <T>(path: string, options?: RequestInit) => Promise<T>;
export const TokenContext = createContext<
  (() => Promise<string | null>) | null
>(null);
export const apiBase =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080";
export const APIContext = createContext<Request | null>(null);
export function useAPI() {
  const value = useContext(APIContext);
  if (!value) throw new Error("Session required");
  return value;
}
export class APIError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(
  token: string | null,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${apiBase}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok)
    throw new APIError(
      res.status,
      body?.error?.message || "Request failed. Please try again.",
    );
  if (!body || typeof body !== "object" || !("data" in body))
    throw new Error(
      "Waypoint received an incomplete response. Refresh to check your latest changes.",
    );
  // Notify read-only views in other tabs. Never broadcast booking data,
  // and never turn a successful write into a failure if storage is blocked.
  if (options.method === "PUT" && path.endsWith("/organizer"))
    notifyOrganizer(path);
  return body.data as T;
}
export function notifyOrganizer(path: string) {
  const channel = organizerChannel(path);
  channel?.postMessage("reload");
  channel?.close();
}

function organizerChannel(path: string) {
  try {
    return new BroadcastChannel("waypoint:" + path);
  } catch {
    return null;
  }
}

// Editors retain their draft and use the server revision check on save.
export function useOrganizerUpdates(path: string | null, reload: () => void) {
  useEffect(() => {
    if (!path) return;
    const channel = organizerChannel(path);
    if (!channel) return;
    channel.onmessage = reload;
    return () => channel.close();
  }, [path, reload]);
}
export function useResource<T>(path: string | null, refreshKey = "") {
  const api = useAPI();
  const [result, setResult] = useState<{
    path: string;
    data: T | null;
    error: string;
    status?: number;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    if (!path) return;
    let active = true;
    const abort = new AbortController();
    api<T>(path, { signal: abort.signal })
      .then((value) => {
        if (active) {
          setResult({ path, data: value, error: "" });
        }
      })
      .catch((e) => {
        if (active)
          setResult((previous) => ({
            path,
            data:
              previous?.path === path && ![401, 403, 404].includes(e.status)
                ? previous.data
                : null,
            status: e.status,
            error: e.message,
          }));
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [api, path, revision, refreshKey]);
  const current = result?.path === path ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error || "",
    status: current?.status,
    loading: !!path && current === null,
    reload,
  };
}
export function json(method: string, body?: unknown): RequestInit {
  return {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}
