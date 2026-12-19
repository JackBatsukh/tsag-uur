import { json, sameOrigin } from "../http";
import { jobRunner } from "../objects/job-runner";
import { liveHub } from "../objects/live-hub";
import { allowRequest } from "../objects/rate-limiter";
import { vapidKeys } from "../push/store";

/**
 * GET /api/live — WebSocket to the shared LiveHub. The Worker only checks
 * and forwards; the Durable Object owns the sockets.
 */
export async function live(request: Request, env: Env): Promise<Response> {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return json({ error: "WebSocket required" }, 426);
  }
  // Browsers always send Origin on WebSocket handshakes; refuse other sites.
  if (!request.headers.get("Origin") || !sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  if (!await allowRequest(env, request, "live")) return json({ error: "Too many connections" }, 429, "no-store", { "Retry-After": "60" });
  return liveHub(env).fetch(request);
}

/**
 * GET /api/health — what is configured and when each background step last
 * succeeded or failed. No secrets, no user data.
 */
export async function health(env: Env): Promise<Response> {
  const [jobs, connections] = await Promise.all([
    jobRunner(env).status().catch(() => null),
    liveHub(env).connections().catch(() => null),
  ]);
  return json({
    ok: jobs !== null,
    now: new Date().toISOString(),
    configured: {
      push: vapidKeys(env) !== null,
      firms: Boolean(env.NASA_FIRMS_MAP_KEY?.trim()),
    },
    liveConnections: connections,
    jobs,
  }, jobs ? 200 : 503);
}
