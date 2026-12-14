"use client";

import { useContext, useEffect, useEffectEvent, useState } from "react";
import { apiBase, TokenContext } from "./api";
import type { Trip } from "./types";

// The socket only announces commits. A fresh authorized GET supplies the data.
// Check the snapshot on every reconnect so missed Pub/Sub messages don't matter.
export function useTripLive(trip: Trip | null, reload: () => void) {
  const id = trip?.id;
  const [denied, setDenied] = useState<string>();
  const getToken = useContext(TokenContext);
  const check = useEffectEvent((revision: number) => {
    if (revision !== trip?.live_revision) reload();
  });

  useEffect(() => {
    if (!id || !getToken) return;
    let stopped = false;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let connecting: ReturnType<typeof setTimeout>;
    let attempts = 0;
    function reconnect(code?: number) {
      if (stopped) return;
      // A denial invalidates previously rendered data. A temporary network
      // failure gets a normal GET as a fallback while the socket reconnects.
      if (code === 4404) {
        setDenied(id);
        return;
      }
      const delay =
        code === 4429 ? 60000 : Math.min(1000 * 2 ** attempts++, 15000);
      retry = setTimeout(() => {
        if (attempts > 1) reload();
        void connect();
      }, delay);
    }
    async function connect() {
      try {
        const token = await getToken!();
        if (stopped) return;
        if (!token) {
          reload();
          return;
        }
        const url = new URL(
          apiBase + "/api/v1/trips/" + id + "/live",
          window.location.origin,
        );
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        const ws = new WebSocket(url);
        socket = ws;
        connecting = setTimeout(() => ws.close(), 10000);
        ws.onopen = () => ws.send(JSON.stringify({ token }));
        ws.onmessage = (event) => {
          clearTimeout(connecting);
          attempts = 0;
          const { revision } = JSON.parse(event.data);
          if (!stopped && Number.isSafeInteger(revision)) check(revision);
        };
        ws.onclose = ({ code }) => {
          clearTimeout(connecting);
          reconnect(code);
        };
      } catch {
        reconnect();
      }
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(connecting);
      socket?.close();
    };
  }, [id, getToken, reload]);
  return !!id && denied === id;
}
