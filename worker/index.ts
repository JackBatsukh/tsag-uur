import { errorMessage, json, log, methodNotAllowed, secure } from "./http";
import { jobRunner } from "./objects/job-runner";
import { farmForecast, pointAlerts, pointForecast } from "./routes/forecasts";
import { herderForecast } from "./routes/herder-forecast";
import { home } from "./routes/home";
import { livestockNotice, livestockNoticeReceived } from "./routes/livestock-notice";
import { livestockSearch } from "./routes/livestock-search";
import { fireHotspots, weatherGrid } from "./routes/products";
import { pushSubscribe } from "./routes/push";
import { health, live } from "./routes/system";

export { JobRunner } from "./objects/job-runner";
export { LiveHub } from "./objects/live-hub";
export { RateLimiter } from "./objects/rate-limiter";

type Handler = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

/** Every API route, with the methods it accepts. */
const ROUTES: Readonly<Record<string, { readonly methods: readonly string[]; readonly handle: Handler }>> = {
  "/api/point-forecast": { methods: ["GET"], handle: pointForecast },
  "/api/farm-forecast": { methods: ["GET"], handle: farmForecast },
  "/api/alerts": { methods: ["GET"], handle: pointAlerts },
  "/api/herder-forecast": { methods: ["GET"], handle: (request, env) => herderForecast(request, env) },
  "/api/livestock-search": { methods: ["GET"], handle: (request, env) => livestockSearch(request, env) },
  "/api/livestock-notice": { methods: ["GET", "POST", "DELETE"], handle: (request, env) => livestockNotice(request, env) },
  "/api/livestock-notice/received": { methods: ["POST"], handle: (request, env) => livestockNoticeReceived(request, env) },
  "/api/weather-grid": { methods: ["GET"], handle: weatherGrid },
  "/api/fire-hotspots": { methods: ["GET"], handle: (_request, env, ctx) => fireHotspots(env, ctx) },
  "/api/push/subscribe": { methods: ["GET", "POST", "DELETE"], handle: (request, env) => pushSubscribe(request, env) },
  "/api/live": { methods: ["GET"], handle: (request, env) => live(request, env) },
  "/api/health": { methods: ["GET"], handle: (_request, env) => health(env) },
};

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/") {
    return request.method === "GET" || request.method === "HEAD" ? home(request, env, ctx) : env.ASSETS.fetch(request);
  }
  const entry = ROUTES[pathname];
  if (!entry) return json({ error: "Not found" }, 404);
  const method = request.method === "HEAD" ? "GET" : request.method;
  if (!entry.methods.includes(method)) return methodNotAllowed(entry.methods);
  return entry.handle(request, env, ctx);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env, ctx);
    } catch (error) {
      log("error", "request.unhandled", { path: new URL(request.url).pathname, error: errorMessage(error) });
      response = json({ error: "Серверийн алдаа гарлаа. Дараа дахин оролдоно уу." }, 500);
    }
    // A WebSocket upgrade must pass through untouched.
    return response.status === 101 ? response : secure(response);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(jobRunner(env).runCycle());
  },
} satisfies ExportedHandler<Env>;
