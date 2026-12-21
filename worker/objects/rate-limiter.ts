import { DurableObject } from "cloudflare:workers";

/**
 * Fixed-window request counters. Unlike the Rate Limiting binding (per
 * location, eventually consistent) one object sees every request for its
 * keys, wherever they arrive. Clients are spread over SHARDS objects by a
 * hash of their IP; counts live in memory only (no storage writes, no
 * stored IPs) and reset if the object is evicted, which is acceptable for
 * abuse control.
 */
export const RATE_LIMITS = {
  /** Subscribe/unsubscribe: writes to D1. */
  write: { limit: 10, windowMs: 60_000 },
  /** Requests that reach Open-Meteo (cache misses, herder and livestock). */
  upstream: { limit: 40, windowMs: 60_000 },
  /** Missing-livestock notices sent to other people's phones. Many phones can
      share one mobile address, so the strict limit is per phone number (D1). */
  notice: { limit: 10, windowMs: 60 * 60_000 },
  /** Opening a notice or checking how it is going. */
  noticeRead: { limit: 60, windowMs: 60_000 },
  /** WebSocket connections to the live hub. */
  live: { limit: 12, windowMs: 60_000 },
} as const;

export type RateLimitGroup = keyof typeof RATE_LIMITS;

const SHARDS = 16;

export class RateLimiter extends DurableObject<Env> {
  private readonly windows = new Map<string, { start: number; windowMs: number; count: number }>();
  private lastSweep = 0;

  /** Counts one request; returns false once the key is over its limit. */
  hit(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now();
    if (now - this.lastSweep > 60_000) {
      for (const [stored, window] of this.windows) if (now - window.start >= window.windowMs) this.windows.delete(stored);
      this.lastSweep = now;
    }
    const window = this.windows.get(key);
    if (!window || now - window.start >= windowMs) {
      this.windows.set(key, { start: now, windowMs, count: 1 });
      return true;
    }
    window.count += 1;
    return window.count <= limit;
  }
}

async function clientKey(request: Request): Promise<{ readonly shard: number; readonly key: string }> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tsag-uur:${ip}`)));
  const key = [...digest.subarray(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { shard: digest[0]! % SHARDS, key };
}

/**
 * True when the request may proceed. Fails open: if the limiter itself is
 * unavailable, the app keeps working.
 */
export async function allowRequest(env: Env, request: Request, group: RateLimitGroup): Promise<boolean> {
  try {
    const { shard, key } = await clientKey(request);
    const { limit, windowMs } = RATE_LIMITS[group];
    const stub = env.LIMITER.get(env.LIMITER.idFromName(`shard-${shard}`));
    return await stub.hit(`${group}:${key}`, limit, windowMs);
  } catch {
    return true;
  }
}
