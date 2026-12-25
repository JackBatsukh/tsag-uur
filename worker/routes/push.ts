import { parseSubscribeRequest, subscriptionId } from "@/features/alerts/push-subscription";

import { errorMessage, json, log, NO_STORE, readJsonBody, sameOrigin } from "../http";
import { jobRunner } from "../objects/job-runner";
import { allowRequest } from "../objects/rate-limiter";
import { deleteSubscription, saveSubscription, vapidKeys } from "../push/store";

const NOT_CONFIGURED = { error: "Мэдэгдэл илгээх сервер тохируулагдаагүй байна. Апп доторх анхааруулга ажиллана." };
const MAX_BODY_BYTES = 8 * 1_024;

/**
 * /api/push/subscribe
 *   GET     whether push works, and the public VAPID key
 *   POST    store or renew a subscription (rounded points, chosen types)
 *   DELETE  remove a subscription and everything stored for it
 */
export async function pushSubscribe(request: Request, env: Env): Promise<Response> {
  const keys = vapidKeys(env);
  if (request.method === "GET") {
    return json({ configured: keys !== null, publicKey: keys?.publicKey ?? null });
  }
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  if (!keys) return json(NOT_CONFIGURED, 503);
  if (!await allowRequest(env, request, "write")) {
    return json({ error: "Хэт олон хүсэлт ирлээ. Нэг минутын дараа дахин оролдоно уу." }, 429, NO_STORE, { "Retry-After": "60" });
  }
  const body = await readJsonBody(request, MAX_BODY_BYTES);

  if (request.method === "POST") {
    if (body === null) return json({ error: "Бүртгэлийн мэдээлэл буруу байна." }, 400);
    const record = parseSubscribeRequest(body);
    if ("error" in record) return json(record, 400);
    try {
      await saveSubscription(env.DB, record);
      if (record.types.includes("herder-lost-livestock")) {
        // Searches that started before this phone turned notices on.
        await jobRunner(env).catchUp(record.id).catch((error: unknown) => log("warn", "notice.catchup_failed", { error: errorMessage(error) }));
      }
      return json({ ok: true, points: record.points, types: record.types });
    } catch (error) {
      log("error", "push.save_failed", { error: errorMessage(error) });
      return json({ error: "Бүртгэлийг хадгалж чадсангүй. Дараа дахин оролдоно уу." }, 502);
    }
  }

  // DELETE
  const endpoint = (body as { endpoint?: unknown } | null)?.endpoint;
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || endpoint.length > 1_000) {
    return json({ error: "Хаяг буруу байна." }, 400);
  }
  try {
    await deleteSubscription(env.DB, subscriptionId(endpoint));
    return json({ ok: true });
  } catch (error) {
    log("error", "push.delete_failed", { error: errorMessage(error) });
    return json({ error: "Устгаж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}
