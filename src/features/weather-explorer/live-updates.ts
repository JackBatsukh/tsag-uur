/**
 * "New data" hints from the server (Cloudflare Durable Object LiveHub at
 * /api/live). A message only says that a new weather grid was published;
 * the page then reloads it over HTTP, so a missed message costs nothing but
 * freshness. The socket is open only while the page is visible: phones in
 * the background keep no connection and no radio awake. After three failed
 * connections in a row it stops until the page becomes visible again.
 */
export interface LiveHandlers {
  readonly onGridUpdated: (datasetId: string) => void;
}

const PING_MS = 60_000;
const MAX_FAILURES = 3;

export function subscribeLiveUpdates({ onGridUpdated }: LiveHandlers): () => void {
  if (typeof WebSocket === "undefined") return () => {};
  let socket: WebSocket | null = null;
  let failures = 0;
  let retryTimer: number | undefined;
  let pingTimer: number | undefined;
  let stopped = false;

  const connect = () => {
    if (stopped || document.hidden || socket || failures >= MAX_FAILURES) return;
    const current = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/live`);
    socket = current;
    let opened = false;
    current.onopen = () => {
      opened = true;
      failures = 0;
      pingTimer = window.setInterval(() => {
        if (current.readyState === WebSocket.OPEN) current.send("ping");
      }, PING_MS);
    };
    current.onmessage = (event) => {
      if (event.data === "pong") return;
      try {
        const message = JSON.parse(String(event.data)) as { type?: unknown; datasetId?: unknown };
        if (message.type === "grid-updated" && typeof message.datasetId === "string") onGridUpdated(message.datasetId);
      } catch {
        // Not ours; ignore.
      }
    };
    current.onclose = () => {
      window.clearInterval(pingTimer);
      if (socket === current) socket = null;
      if (!opened) failures += 1;
      if (stopped || document.hidden || failures >= MAX_FAILURES) return;
      // Backoff with jitter so a restart does not reconnect every tab at once.
      const delay = Math.min(300_000, 5_000 * 2 ** failures) * (0.5 + Math.random());
      retryTimer = window.setTimeout(connect, delay);
    };
  };

  const onVisibility = () => {
    window.clearTimeout(retryTimer);
    if (document.hidden) {
      socket?.close(1000, "hidden");
      socket = null;
    } else {
      failures = 0;
      connect();
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  connect();
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    window.clearTimeout(retryTimer);
    window.clearInterval(pingTimer);
    socket?.close(1000, "unmount");
    socket = null;
  };
}
