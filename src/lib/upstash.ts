// Server-side only: never import from client components.

/**
 * Minimal Upstash Redis client over its REST API (no SDK dependency).
 * Configured by UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.
 */
export type RedisCommand = readonly (string | number)[];

export interface RedisConfig {
  readonly url: string;
  readonly token: string;
}

export function redisConfig(): RedisConfig | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  // https only, except a local stand-in during development.
  const allowed = url?.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url ?? "");
  return url && allowed && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

/** Runs the commands in one round trip; returns each result in order. */
export async function redisPipeline(config: RedisConfig, commands: readonly RedisCommand[]): Promise<unknown[]> {
  if (commands.length === 0) return [];
  const response = await fetch(`${config.url}/pipeline`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Upstash ${response.status}`);
  const body = await response.json() as readonly { result?: unknown; error?: string }[];
  return body.map((entry) => {
    if (entry.error) throw new Error(`Upstash: ${entry.error}`);
    return entry.result;
  });
}
