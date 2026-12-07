import { connection } from "next/server";

import { pushConfig, SUBS_SET, subKey } from "@/features/alerts/push-config";
import { parseSubscribeRequest, RECORD_TTL_SECONDS, subscriptionId } from "@/features/alerts/push-subscription";
import { redisPipeline } from "@/lib/upstash";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const NOT_CONFIGURED = { error: "Мэдэгдэл илгээх сервер тохируулагдаагүй байна. Апп доторх анхааруулга ажиллана." };

/** Whether push is available, and the public VAPID key the browser needs. */
export async function GET() {
  await connection();
  const config = pushConfig();
  return json({ configured: config !== null, publicKey: config?.vapidPublicKey ?? null });
}

/** Stores or renews a subscription (rounded locations, chosen alert types). */
export async function POST(request: Request) {
  await connection();
  const config = pushConfig();
  if (!config) return json(NOT_CONFIGURED, 503);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Бүртгэлийн мэдээлэл буруу байна." }, 400);
  }
  const record = parseSubscribeRequest(body);
  if ("error" in record) return json(record, 400);
  try {
    await redisPipeline(config.redis, [
      ["SET", subKey(record.id), JSON.stringify(record), "EX", RECORD_TTL_SECONDS],
      ["SADD", SUBS_SET, record.id],
    ]);
    return json({ ok: true, points: record.points, types: record.types });
  } catch {
    return json({ error: "Бүртгэлийг хадгалж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}

/** Removes a subscription and everything stored for it. */
export async function DELETE(request: Request) {
  await connection();
  const config = pushConfig();
  if (!config) return json(NOT_CONFIGURED, 503);
  let endpoint: unknown;
  try {
    endpoint = ((await request.json()) as { endpoint?: unknown }).endpoint;
  } catch {
    endpoint = null;
  }
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return json({ error: "Хаяг буруу байна." }, 400);
  const id = subscriptionId(endpoint);
  try {
    await redisPipeline(config.redis, [["DEL", subKey(id)], ["SREM", SUBS_SET, id]]);
    return json({ ok: true });
  } catch {
    return json({ error: "Устгаж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}
