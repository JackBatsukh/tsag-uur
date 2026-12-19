import { SECURITY_HEADERS } from "./security";

export const NO_STORE = "no-store";

/** Adds the security headers to a response the Worker built or passed through. */
export function secure(response: Response): Response {
  // Responses from fetch()/ASSETS have immutable headers; copy when needed.
  const result = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!result.headers.has(name)) result.headers.set(name, value);
  }
  return result;
}

export function json(body: unknown, status = 200, cacheControl = NO_STORE, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", cacheControl);
  return new Response(JSON.stringify(body), { status, headers });
}

export function methodNotAllowed(allow: readonly string[]): Response {
  return json({ error: "Method not allowed" }, 405, NO_STORE, { Allow: allow.join(", ") });
}

/** Reads a JSON body of at most `maxBytes`, or returns null. */
export async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return null;
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Browsers send Origin on cross-site and on all non-GET requests. A state-
 * changing request from another site is refused (CSRF), as is a WebSocket
 * opened by another site.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin === null || origin === new URL(request.url).origin;
}

/** Parses a finite number query parameter. */
export function numberParam(params: URLSearchParams, name: string): number {
  const raw = params.get(name);
  return raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
}

/** One structured log line (Workers Logs indexes JSON fields). */
export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
