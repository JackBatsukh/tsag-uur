/**
 * Two-tier cache for small upstream JSON (point, field and alert forecasts):
 *   1. isolate memory (LRU Map): free, fastest, lost when the isolate ends;
 *   2. the data-center Cache API: shared by isolates in one location. It is
 *      a no-op on *.workers.dev, so a custom domain makes it effective.
 * Concurrent misses for one key share a single upstream request. When the
 * upstream fails, a copy younger than `staleMs` is returned marked stale;
 * nothing is ever invented.
 */
export interface CachePolicy {
  /** Served without asking upstream. */
  readonly freshMs: number;
  /** Still served (as stale) when upstream fails. */
  readonly staleMs: number;
  readonly maxEntries: number;
}

export interface CacheResult<Value> {
  readonly value: Value;
  readonly storedAt: number;
  readonly stale: boolean;
}

interface Entry<Value> {
  readonly value: Value;
  readonly storedAt: number;
}

/** Thrown by a guard to refuse an upstream request (e.g. rate limited). */
export class UpstreamRefused extends Error {}

const EDGE_ORIGIN = "https://edge-cache.tsag-uur.invalid";

export class EdgeCache<Value> {
  private readonly memory = new Map<string, Entry<Value>>();
  private readonly inflight = new Map<string, Promise<Entry<Value>>>();

  constructor(private readonly namespace: string, private readonly policy: CachePolicy) {}

  private remember(key: string, entry: Entry<Value>): void {
    this.memory.delete(key);
    this.memory.set(key, entry);
    // Map keeps insertion order: drop the oldest entries first.
    while (this.memory.size > this.policy.maxEntries) this.memory.delete(this.memory.keys().next().value!);
  }

  private edgeUrl(key: string): string {
    return `${EDGE_ORIGIN}/${this.namespace}/${encodeURIComponent(key)}`;
  }

  private async readEdge(key: string): Promise<Entry<Value> | null> {
    try {
      const hit = await caches.default.match(this.edgeUrl(key));
      return hit ? await hit.json() as Entry<Value> : null;
    } catch {
      return null;
    }
  }

  private writeEdge(key: string, entry: Entry<Value>, ctx: ExecutionContext): void {
    const response = new Response(JSON.stringify(entry), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${Math.floor(this.policy.staleMs / 1_000)}`,
      },
    });
    ctx.waitUntil(caches.default.put(this.edgeUrl(key), response).catch(() => undefined));
  }

  async get(
    key: string,
    load: () => Promise<Value>,
    ctx: ExecutionContext,
    /** Runs once before an upstream request; throw UpstreamRefused to stop it. */
    guard?: () => Promise<void>,
  ): Promise<CacheResult<Value>> {
    const now = Date.now();
    let known: Entry<Value> | null = this.memory.get(key) ?? null;
    if (known && now - known.storedAt < this.policy.freshMs) return { ...known, stale: false };

    const edge = await this.readEdge(key);
    if (edge && (!known || edge.storedAt > known.storedAt)) {
      known = edge;
      this.remember(key, edge);
    }
    if (known && now - known.storedAt < this.policy.freshMs) return { ...known, stale: false };

    try {
      let pending = this.inflight.get(key);
      if (!pending) {
        pending = (async () => {
          await guard?.();
          const entry: Entry<Value> = { value: await load(), storedAt: Date.now() };
          this.remember(key, entry);
          this.writeEdge(key, entry, ctx);
          return entry;
        })().finally(() => this.inflight.delete(key));
        this.inflight.set(key, pending);
      }
      return { ...await pending, stale: false };
    } catch (error) {
      if (known && Date.now() - known.storedAt < this.policy.staleMs) return { ...known, stale: true };
      throw error;
    }
  }
}
