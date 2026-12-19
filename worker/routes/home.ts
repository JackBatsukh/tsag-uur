import { log } from "../http";
import { HERO_KV_KEY, renderHero } from "../jobs/hero";
import type { HeroSnapshot } from "../jobs/hero";
import { jobRunner } from "../objects/job-runner";

/** The job runner refreshes every 15 min; past this the snapshot is overdue. */
const HERO_OVERDUE_MS = 45 * 60 * 1_000;
/** Same limit as the browser's own saved copy. */
const HERO_MAX_AGE_MS = 24 * 60 * 60 * 1_000;

let loadingHero: string | null = null;

/** JSON safe inside <script>: no "</script>", no HTML comment openers. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * GET / — the static home page from Assets, streamed through HTMLRewriter:
 *   - the hero slot ([data-edge-hero]) gets Ulaanbaatar's forecast, rendered
 *     by the job runner with the same React component the page uses;
 *   - the forecast JSON goes into <script id="edge-forecast"> so the client
 *     starts with the same data and does not refetch it.
 * The HTML is never delayed by an upstream call: without a snapshot the
 * hero shows its loading state and the client fetches as before.
 */
export async function home(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const [page, snapshot] = await Promise.all([
    env.ASSETS.fetch(request),
    env.WEATHER_KV.get<HeroSnapshot>(HERO_KV_KEY, { type: "json", cacheTtl: 60 }).catch((error: unknown) => {
      log("warn", "hero.kv_read_failed", { error: String(error) });
      return null;
    }),
  ]);
  if (!page.ok || !(page.headers.get("Content-Type") ?? "").includes("text/html")) return page;

  const age = snapshot ? Date.now() - snapshot.storedAt : Number.POSITIVE_INFINITY;
  if (age > HERO_OVERDUE_MS) {
    ctx.waitUntil(jobRunner(env).kick("hero").catch(() => undefined));
  }
  const usable = snapshot && age < HERO_MAX_AGE_MS ? snapshot : null;
  const heroHtml = usable?.html ?? (loadingHero ??= renderHero(null));

  const rewritten = new HTMLRewriter()
    .on("[data-edge-hero]", {
      element(element) {
        element.setInnerContent(heroHtml, { html: true });
      },
    })
    .on("head", {
      element(element) {
        if (usable) {
          element.append(`<script id="edge-forecast" type="application/json">${scriptJson(usable.forecast)}</script>`, { html: true });
        }
      },
    })
    .transform(page);

  const headers = new Headers(rewritten.headers);
  // The page now carries live data: browsers revalidate it every time.
  headers.set("Cache-Control", "no-cache");
  headers.delete("ETag");
  headers.delete("Last-Modified");
  return new Response(rewritten.body, { status: rewritten.status, headers });
}
