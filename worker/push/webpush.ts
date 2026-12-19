/**
 * Web Push with WebCrypto only (no Node `web-push`):
 *   - VAPID (RFC 8292): an ES256 JWT for the push service's origin;
 *   - payload encryption "aes128gcm" (RFC 8188 + RFC 8291).
 * Runs in Workers and in Node >= 20 (tests decrypt with an independent
 * implementation).
 */
export interface PushSubscriptionKeys {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

export interface VapidKeys {
  /** base64url, 65-byte uncompressed P-256 point (from `web-push generate-vapid-keys`). */
  readonly publicKey: string;
  /** base64url, 32-byte private scalar. */
  readonly privateKey: string;
  /** mailto: or https: contact for the push service operator. */
  readonly subject: string;
}

export interface PushOptions {
  /** Seconds the push service keeps an undelivered message. */
  readonly ttl: number;
  readonly urgency?: "very-low" | "low" | "normal" | "high";
}

export type PushResult =
  | { readonly ok: true; readonly status: number }
  /** gone: the browser dropped the subscription (404/410); delete it. */
  | { readonly ok: false; readonly status: number; readonly gone: boolean };

const encoder = new TextEncoder();
/** One record: payloads are a few hundred bytes. */
const RECORD_SIZE = 4096;
const MAX_PAYLOAD_BYTES = RECORD_SIZE - 17 - 86;

export function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** RFC 8291 §3.4 + RFC 8188 §2: one record, delimiter 0x02, no padding. */
export async function encryptPayload(
  payload: Uint8Array,
  subscriberPublicKey: Uint8Array,
  authSecret: Uint8Array,
  /** For tests only: fixed ephemeral key pair and salt. */
  fixed?: { readonly keyPair: CryptoKeyPair; readonly salt: Uint8Array },
): Promise<Uint8Array> {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error("Push payload too large");
  if (subscriberPublicKey.length !== 65 || subscriberPublicKey[0] !== 4) throw new Error("Invalid p256dh key");
  if (authSecret.length < 16) throw new Error("Invalid auth secret");

  const keyPair = fixed?.keyPair ?? await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const localPublicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey) as ArrayBuffer);
  const subscriberKey = await crypto.subtle.importKey("raw", subscriberPublicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // The runtime takes `public` (Web Crypto spec); Workers' types spell it `$public`.
  const ecdh = { name: "ECDH", public: subscriberKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdh, keyPair.privateKey, 256));

  const keyInfo = concat(encoder.encode("WebPush: info\0"), subscriberPublicKey, localPublicKey);
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    aesKey,
    concat(payload, Uint8Array.of(2)),
  ));

  const header = new Uint8Array(16 + 4 + 1 + localPublicKey.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = localPublicKey.length;
  header.set(localPublicKey, 21);
  return concat(header, ciphertext);
}

async function importVapidPrivateKey(keys: VapidKeys): Promise<CryptoKey> {
  const publicKey = base64UrlDecode(keys.publicKey);
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error("Invalid VAPID public key");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey.replace(/=+$/, ""),
      x: base64UrlEncode(publicKey.subarray(1, 33)),
      y: base64UrlEncode(publicKey.subarray(33, 65)),
      ext: false,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

const jwtCache = new Map<string, { readonly token: string; readonly expiresAt: number }>();

/** ES256 JWT for one push-service origin, reused for an hour of its 12 h life. */
export async function vapidToken(keys: VapidKeys, audience: string, now = Date.now()): Promise<string> {
  const cacheKey = `${keys.publicKey}|${audience}`;
  const cached = jwtCache.get(cacheKey);
  if (cached && cached.expiresAt - now > 11 * 60 * 60 * 1_000) return cached.token;
  const expiresAt = now + 12 * 60 * 60 * 1_000;
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(encoder.encode(JSON.stringify({
    aud: audience,
    exp: Math.floor(expiresAt / 1_000),
    sub: keys.subject,
  })));
  const unsigned = `${header}.${claims}`;
  // WebCrypto ECDSA returns IEEE P1363 (r || s), the form JWS expects.
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await importVapidPrivateKey(keys),
    encoder.encode(unsigned),
  ));
  const token = `${unsigned}.${base64UrlEncode(signature)}`;
  jwtCache.set(cacheKey, { token, expiresAt });
  return token;
}

export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  payload: string,
  keys: VapidKeys,
  options: PushOptions,
): Promise<PushResult> {
  const endpoint = new URL(subscription.endpoint);
  if (endpoint.protocol !== "https:") return { ok: false, status: 0, gone: true };
  const body = await encryptPayload(
    encoder.encode(payload),
    base64UrlDecode(subscription.keys.p256dh),
    base64UrlDecode(subscription.keys.auth),
  );
  const token = await vapidToken(keys, endpoint.origin);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${token}, k=${keys.publicKey}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(options.ttl),
      Urgency: options.urgency ?? "normal",
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  // Drain the body so the connection is released.
  await response.arrayBuffer().catch(() => undefined);
  if (response.ok) return { ok: true, status: response.status };
  return { ok: false, status: response.status, gone: response.status === 404 || response.status === 410 };
}
