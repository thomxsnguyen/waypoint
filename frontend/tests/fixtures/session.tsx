"use client";
// Development-only test adapter selected by next.config.ts, never a production login.
import { Header } from "@/components/workspace-header";
import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { TokenContext, APIContext, request } from "@/lib/api";
const subscribe = (cb: () => void) => {
  window.addEventListener("e2e-session", cb);
  return () => window.removeEventListener("e2e-session", cb);
};
const snapshot = () => sessionStorage.getItem("waypoint-e2e-user") || "";
const empty = () => null;
function change(user: string) {
  sessionStorage.setItem("waypoint-e2e-user", user);
  window.dispatchEvent(new Event("e2e-session"));
}
export function AppSession({ children }: { children: ReactNode }) {
  const user = useSyncExternalStore(subscribe, snapshot, empty);
  const getToken = useCallback(async () => user, [user]);
  const api = useCallback(
    <T,>(path: string, options?: RequestInit) =>
      request<T>(user, path, options),
    [user],
  );
  return (
    <>
      <Header
        account={
          user && (
            <button className="small secondary" onClick={() => change("")}>
              Sign out
            </button>
          )
        }
      />
      {user ? (
        <APIContext.Provider key={user} value={api}>
          <TokenContext.Provider value={getToken}>
            {children}
          </TokenContext.Provider>
        </APIContext.Provider>
      ) : (
        <main className="container">
          <h1>Sign in</h1>
          <div className="actions">
            <button
              disabled={user === null}
              onClick={() => change("e2e-user-a")}
            >
              Sign in as traveler A
            </button>
            <button
              disabled={user === null}
              onClick={() => change("e2e-user-b")}
            >
              Sign in as traveler B
            </button>
          </div>
        </main>
      )}
    </>
  );
}
