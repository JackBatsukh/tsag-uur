// Server-side only: reads secrets from the environment.
import webpush from "web-push";

import { redisConfig } from "@/lib/upstash";
import type { RedisConfig } from "@/lib/upstash";

export interface PushConfig {
  readonly redis: RedisConfig;
  readonly vapidPublicKey: string;
}

let vapidReady = false;

/**
 * Web Push needs VAPID keys and the subscription store. Without all of
 * them the subscribe endpoints answer "not configured" honestly.
 */
export function pushConfig(): PushConfig | null {
  const redis = redisConfig();
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!redis || !publicKey || !privateKey || !subject) return null;
  if (!vapidReady) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidReady = true;
  }
  return { redis, vapidPublicKey: publicKey };
}

export const SUBS_SET = "push:subs";
export const subKey = (id: string) => `push:sub:${id}`;
export const sentKey = (id: string, dedupe: string) => `push:sent:${id}:${dedupe}`;
export const rateKey = (id: string) => `push:rate:${id}`;
