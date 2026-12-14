export class GmailError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly retryAt: number,
  ) {
    super(message);
  }
}

// Show only known reasons. Google error payloads can contain request details.
async function gmailError(response: Response, readingMessage: boolean) {
  const body = await response.json().catch(() => null);
  const reasons = [
    ...(Array.isArray(body?.error?.errors) ? body.error.errors : []),
    ...(Array.isArray(body?.error?.details) ? body.error.details : []),
  ].map((item) => item?.reason);
  const retryHeader = response.headers.get("Retry-After");
  const retryAt = retryHeader
    ? /^\d+$/.test(retryHeader)
      ? Date.now() + Number(retryHeader) * 1000
      : Date.parse(retryHeader)
    : 0;
  let retry = false;
  const has = (...codes: string[]) =>
    codes.some((code) => reasons.includes(code));
  const status = response.status;
  const prefix = `Gmail ${readingMessage ? "message" : "search"} error (${status}). `;
  let hint = "Try again later.";
  if (has("dailyLimitExceeded", "DAILY_LIMIT_EXCEEDED")) {
    hint = "Gmail’s daily limit was reached. Try again after it resets.";
  } else if (has("SERVICE_DISABLED", "accessNotConfigured")) {
    hint =
      "Enable the Gmail API in the Google Cloud project that owns Waypoint’s OAuth client. Wait a few minutes, then try again.";
  } else if (status === 401) {
    hint = "Your session expired or is invalid. Connect Gmail again.";
  } else if (
    has("insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT")
  ) {
    hint =
      "Connect Gmail again and allow Waypoint to read email on the Google consent screen.";
  } else if (has("domainPolicy")) {
    hint =
      "Your Google Workspace administrator blocks Gmail access for this app.";
  } else if (
    status === 429 ||
    has(
      "userRateLimitExceeded",
      "rateLimitExceeded",
      "quotaExceeded",
      "RATE_LIMIT_EXCEEDED",
    )
  ) {
    retry = true;
    hint = "Gmail is busy. Wait a moment before resuming.";
  } else if ([500, 502, 503, 504].includes(status)) {
    retry = true;
  } else if (status === 403) {
    hint =
      "Google denied access. Check that the Gmail API is enabled and read access was granted.";
  } else if (status === 400) {
    hint =
      "Google rejected the request. Check that this account has an active Gmail inbox.";
  }
  return new GmailError(retry ? hint : prefix + hint, retry, retryAt || 0);
}

// Share a conservative rolling budget between import and refresh in this tab.
// https://developers.google.com/workspace/gmail/api/guides/quotas
const recent: { time: number; cost: number }[] = [];
let cooldown = 0;
type Pause = (seconds: number) => void;

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(
      () => {
        signal.removeEventListener("abort", abort);
        resolve();
      },
      Math.min(ms, 60_000),
    );
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function reserve(cost: number, signal: AbortSignal, onPause?: Pause) {
  for (;;) {
    signal.throwIfAborted();
    const now = Date.now();
    while (recent.length && recent[0].time <= now - 60_000) recent.shift();
    const total = recent.reduce((sum, r) => sum + r.cost, 0);
    const until = Math.max(
      cooldown,
      total + cost > 5400 ? recent[0].time + 60_000 : 0,
    );
    if (until <= now) {
      recent.push({ time: now, cost });
      return;
    }
    onPause?.(Math.ceil((until - now) / 1000));
    await wait(until - now, signal);
  }
}

// A projected search with no matches can be {}. An empty body or a
// missing message, however, must never advance the cursor or enter the cache.
function validResponse(body: unknown, id: string, metadata: boolean) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (id) {
    // A Subject-only metadata request can return just the message ID.
    if (!("payload" in body)) return metadata && "id" in body && body.id === id;
    return (
      !!body.payload &&
      typeof body.payload === "object" &&
      !Array.isArray(body.payload)
    );
  }
  return (
    !("error" in body) &&
    (!("nextPageToken" in body) || typeof body.nextPageToken === "string") &&
    (!("messages" in body) ||
      (Array.isArray(body.messages) &&
        body.messages.every(
          (m) => typeof m?.id === "string" && m.id.length > 0,
        )))
  );
}

export async function getGmail<T>(
  token: string,
  signal: AbortSignal,
  id: string,
  params: Record<string, string>,
  onPause?: Pause,
): Promise<T | undefined> {
  const query = new URLSearchParams(params);
  if (params.format === "metadata") {
    query.append("metadataHeaders", "Subject");
  }
  const cost = !id ? 5 : params.format === "metadata" ? 20 : 60;
  const url =
    "https://gmail.googleapis.com/gmail/v1/users/me/messages" +
    (id ? "/" + encodeURIComponent(id) : "") +
    "?" +
    query;
  for (let attempt = 0; ; attempt++) {
    await reserve(cost, signal, onPause);
    // Bound both the initial connection and a stalled response body. The
    // caller can resume at this request without reconnecting or losing edits.
    const deadline = new AbortController();
    const timer = setTimeout(
      () =>
        deadline.abort(
          new GmailError("Gmail timed out. Try again in a moment.", true, 0),
        ),
      30_000,
    );
    let error: GmailError;
    try {
      const response = await fetch(url, {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: AbortSignal.any([signal, deadline.signal]),
      });
      if (id && response.status === 404) return;
      if (response.ok) {
        const body: unknown = await response.json().catch(() => null);
        signal.throwIfAborted();
        deadline.signal.throwIfAborted();
        if (validResponse(body, id, params.format === "metadata"))
          return body as T;
        error = new GmailError(
          "Gmail returned an incomplete response. Try again in a moment.",
          true,
          0,
        );
      } else {
        error = await gmailError(response, Boolean(id));
        deadline.signal.throwIfAborted();
      }
    } catch (cause) {
      // WebKit can replace the abort reason with a generic AbortError.
      signal.throwIfAborted();
      deadline.signal.throwIfAborted();
      throw cause;
    } finally {
      clearTimeout(timer);
    }
    if (!error.retryable) throw error;
    cooldown = Math.max(
      cooldown,
      error.retryAt,
      Date.now() + 1000 * 2 ** attempt + Math.random() * 250,
    );
    if (attempt >= 2) throw error;
  }
}
