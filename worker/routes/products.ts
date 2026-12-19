import type { FireHotspotPayload } from "@/features/fire/firms";

import { json, log } from "../http";
import { FIRMS_KV_KEY, firmsBase } from "../jobs/firms";
import type { FirmsSnapshot } from "../jobs/firms";
import { GRID_OBJECT_KEY } from "../jobs/grid";
import { jobRunner } from "../objects/job-runner";
import type { Pipeline } from "../objects/job-runner";

const MINUTE = 60 * 1_000;
/** The cron refreshes every 15 min; older than this means refreshes fail. */
const GRID_REFRESH_OVERDUE_MS = 45 * MINUTE;
/** Older grids are not served at all (same limit as before). */
const GRID_MAX_AGE_MS = 6 * 60 * MINUTE;
const FIRMS_FRESH_MS = 45 * MINUTE;
const FIRMS_MAX_AGE_MS = 3 * 60 * MINUTE;

function kick(env: Env, ctx: ExecutionContext, pipeline: Pipeline): void {
  ctx.waitUntil(jobRunner(env).kick(pipeline).catch((error: unknown) => {
    log("warn", "jobs.kick_failed", { pipeline, error: String(error) });
  }));
}

/* ---------------- /api/weather-grid ---------------- */

interface GridCopy {
  readonly body: ArrayBuffer;
  readonly etag: string;
  readonly generatedAt: number;
  readonly checkedAt: number;
}

/** The R2 object kept in isolate memory for a minute: no R2 read per request. */
let gridCopy: GridCopy | null = null;
const GRID_MEMORY_MS = 60 * 1_000;

async function loadGrid(env: Env): Promise<GridCopy | null> {
  if (gridCopy && Date.now() - gridCopy.checkedAt < GRID_MEMORY_MS) return gridCopy;
  const object = await env.PRODUCTS.get(GRID_OBJECT_KEY);
  if (!object) return null;
  const generatedAt = Date.parse(object.customMetadata?.generatedAt ?? "") || object.uploaded.getTime();
  gridCopy = { body: await object.arrayBuffer(), etag: object.httpEtag, generatedAt, checkedAt: Date.now() };
  return gridCopy;
}

/**
 * GET /api/weather-grid — the published GFS grid, streamed from R2 without
 * parsing (no CPU spent on 170 KB of JSON). Same payload and headers as
 * before: a `Warning` header marks a grid whose refresh is overdue.
 */
export async function weatherGrid(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  let copy: GridCopy | null;
  try {
    copy = await loadGrid(env);
  } catch (error) {
    log("error", "grid.r2_read_failed", { error: String(error) });
    copy = gridCopy;
  }
  const age = copy ? Date.now() - copy.generatedAt : Number.POSITIVE_INFINITY;
  if (!copy || age > GRID_MAX_AGE_MS) {
    kick(env, ctx, "grid");
    return json({ error: "Open-Meteo GFS урьдчилсан төлвийг одоогоор татаж чадсангүй." }, 502, "public, max-age=60");
  }
  const overdue = age > GRID_REFRESH_OVERDUE_MS;
  if (overdue) kick(env, ctx, "grid");
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": overdue
      ? "public, max-age=60, s-maxage=300, stale-while-revalidate=1800"
      : "public, max-age=300, s-maxage=900, stale-while-revalidate=1800",
    ETag: copy.etag,
  });
  if (overdue) headers.set("Warning", '110 - "Open-Meteo refresh failed; serving a recent cached grid"');
  if (request.headers.get("If-None-Match") === copy.etag) return new Response(null, { status: 304, headers });
  return new Response(copy.body.slice(0), { headers });
}

/* ---------------- /api/fire-hotspots ---------------- */

/** GET /api/fire-hotspots — NASA FIRMS detections published by the job runner. */
export async function fireHotspots(env: Env, ctx: ExecutionContext): Promise<Response> {
  const send = (body: FireHotspotPayload, status: number, cacheControl: string) => json(body, status, cacheControl);
  if (!env.NASA_FIRMS_MAP_KEY?.trim()) {
    return send({
      ...firmsBase(),
      configured: false,
      hotspots: [],
      messageMn: "NASA FIRMS түлхүүр (MAP_KEY) тохируулаагүй тул галын цэг харуулах боломжгүй. Хуурамч цэг харуулахгүй.",
    }, 200, "public, max-age=60");
  }
  const snapshot = await env.WEATHER_KV.get<FirmsSnapshot>(FIRMS_KV_KEY, { type: "json", cacheTtl: 60 });
  const age = snapshot?.payload ? Date.now() - snapshot.storedAt : Number.POSITIVE_INFINITY;
  if (age > FIRMS_FRESH_MS) kick(env, ctx, "firms");
  if (snapshot?.payload && age <= FIRMS_MAX_AGE_MS && !snapshot.keyProblem) {
    return age <= FIRMS_FRESH_MS
      ? send(snapshot.payload, 200, "public, max-age=300")
      : send({ ...snapshot.payload, stale: true }, 200, "public, max-age=60");
  }
  return send({
    ...firmsBase(),
    configured: true,
    hotspots: [],
    messageMn: snapshot?.keyProblem
      ? "NASA FIRMS түлхүүр (MAP_KEY) буруу эсвэл хүчингүй байна."
      : "NASA FIRMS мэдээллийг одоогоор татаж чадсангүй. Дараа дахин оролдоно уу.",
  }, 502, "no-store");
}
