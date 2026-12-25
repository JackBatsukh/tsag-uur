import { createHash, createHmac, randomBytes } from "node:crypto";

import { subscriptionId } from "@/features/alerts/push-subscription";
import { parseNoticeDetails } from "@/features/herder-mode/livestock-notice";

import { errorMessage, json, log, NO_STORE, readJsonBody, sameOrigin } from "../http";
import { jobRunner } from "../objects/job-runner";
import { allowRequest } from "../objects/rate-limiter";
import { closeNotice, createNotice, noticeProgress, noticeView, openNoticesSentTo, readNotice } from "../push/notices";
import { vapidKeys } from "../push/store";

const MAX_BODY_BYTES = 16 * 1_024;
const SECRET = /^[0-9a-f]{32}$/;
const TOKEN_HEADER = "X-Notice-Token";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const isSecret = (value: unknown): value is string => typeof value === "string" && SECRET.test(value);

/**
 * /api/livestock-notice
 *   GET ?id=            what a neighbour sees after opening the notification
 *   GET ?id= + token    how many phones it was sent to (owner only)
 *   POST                store a notice and tell subscribers near the zone
 *   DELETE              the animals were found: wipe the details, tell the same people
 *
 * There is no way to list notices: the id in the notification is the only
 * key, so phone numbers cannot be collected by asking about places.
 */
export async function livestockNotice(request: Request, env: Env): Promise<Response> {
  const now = Date.now();
  if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  const keys = vapidKeys(env);
  if (!keys) return json({ error: "Мэдэгдэл илгээх сервер тохируулагдаагүй байна." }, 503);
  if (!await allowRequest(env, request, request.method === "POST" ? "notice" : "noticeRead")) {
    return json({ error: "Хэт олон хүсэлт ирлээ. Түр хүлээгээд дахин оролдоно уу." }, 429, NO_STORE, { "Retry-After": "60" });
  }
  try {
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (!isSecret(id)) return json({ status: "gone" });
      const row = await readNotice(env.DB, id, now);
      const token = request.headers.get(TOKEN_HEADER);
      if (token === null) return json(noticeView(row));
      if (!row) return json({ status: "gone", sent: 0 });
      if (!isSecret(token) || sha256(token) !== row.token_hash) return json({ error: "Forbidden" }, 403);
      return json(await noticeProgress(env.DB, row));
    }

    const body = await readJsonBody(request, MAX_BODY_BYTES) as Record<string, unknown> | null;
    if (body === null || typeof body !== "object") return json({ error: "Мэдээлэл буруу байна." }, 400);

    if (request.method === "DELETE") {
      if (!isSecret(body.id) || !isSecret(body.token)) return json({ error: "Мэдээлэл буруу байна." }, 400);
      if (await closeNotice(env.DB, body.id, sha256(body.token), "found", now)) {
        await jobRunner(env).sendNotice(body.id, "found");
      }
      return json({ ok: true });
    }

    const details = parseNoticeDetails(body, now);
    if ("error" in details) return json(details, 400);
    const id = randomBytes(16).toString("hex");
    const token = randomBytes(16).toString("hex");
    const outcome = await createNotice(env.DB, {
      id,
      tokenHash: sha256(token),
      phoneHash: createHmac("sha256", keys.privateKey).update(details.phone).digest("hex"),
      excludeId: typeof body.endpoint === "string" && body.endpoint.length <= 1_000 ? subscriptionId(body.endpoint) : "",
      details,
    }, now);
    if (outcome !== "ok") {
      return json({
        error: outcome === "phone-limit"
          ? "Энэ дугаараас өнөөдөр 3 удаа мэдэгдсэн байна. Маргааш дахин илгээж болно."
          : "Өнөөдрийн мэдэгдлийн тоо дүүрсэн байна. Маргааш дахин оролдоно уу.",
      }, 429);
    }
    const old = body.replaces as { id?: unknown; token?: unknown } | null | undefined;
    if (isSecret(old?.id) && isSecret(old?.token)) await closeNotice(env.DB, old.id, sha256(old.token), "replaced", now);
    await jobRunner(env).sendNotice(id, "lost");
    return json({ id, token }, 201);
  } catch (error) {
    log("error", "livestock_notice.failed", { method: request.method, error: errorMessage(error) });
    return json({ error: "Одоогоор илгээж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}

/**
 * POST /api/livestock-notice/received { endpoint }
 * Searches still going on that this phone was told about, so a missed or
 * dismissed notification still shows when the herder opens the app. The push
 * address is the key: it is known only to that browser, and the answer holds
 * ids only (each opened with GET ?id=), never a list by place.
 */
export async function livestockNoticeReceived(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  if (!vapidKeys(env)) return json({ notices: [] });
  if (!await allowRequest(env, request, "noticeRead")) {
    return json({ error: "Хэт олон хүсэлт ирлээ." }, 429, NO_STORE, { "Retry-After": "60" });
  }
  const body = await readJsonBody(request, 4 * 1_024) as { endpoint?: unknown } | null;
  const endpoint = body?.endpoint;
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || endpoint.length > 1_000) return json({ notices: [] });
  try {
    return json({ notices: await openNoticesSentTo(env.DB, subscriptionId(endpoint), Date.now(), 5) });
  } catch (error) {
    log("error", "livestock_notice.received_failed", { error: errorMessage(error) });
    return json({ notices: [] });
  }
}
