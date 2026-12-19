import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import test from "node:test";

import { base64UrlDecode, base64UrlEncode, encryptPayload, vapidToken } from "../worker/push/webpush.ts";

/**
 * worker/push/webpush.ts uses WebCrypto; the receiving side here is written
 * with node:crypto straight from RFC 8291, so the two meet only through the
 * wire format. (Also checked once against `http_ece`, the library inside
 * the npm `web-push` package.)
 */
function decrypt(body: Uint8Array, receiver: ReturnType<typeof createECDH>, authSecret: Buffer): string {
  const buffer = Buffer.from(body);
  const salt = buffer.subarray(0, 16);
  const recordSize = buffer.readUInt32BE(16);
  const keyLength = buffer[20]!;
  const senderPublicKey = buffer.subarray(21, 21 + keyLength);
  const ciphertext = buffer.subarray(21 + keyLength);
  assert.equal(recordSize, 4096);
  const shared = receiver.computeSecret(senderPublicKey);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), receiver.getPublicKey(), senderPublicKey]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(ciphertext.subarray(-16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  assert.equal(plain.at(-1), 2, "last-record delimiter");
  return plain.subarray(0, -1).toString("utf8");
}

test("an encrypted payload decrypts on the receiving side (aes128gcm)", async () => {
  const receiver = createECDH("prime256v1");
  receiver.generateKeys();
  const authSecret = randomBytes(16);
  const message = JSON.stringify({ title: "Цасан шуурга", body: "Замд болгоомжтой" });
  const body = await encryptPayload(new TextEncoder().encode(message), new Uint8Array(receiver.getPublicKey()), new Uint8Array(authSecret));
  assert.equal(decrypt(body, receiver, authSecret), message);
});

test("bad subscriber keys and oversized payloads are refused", async () => {
  await assert.rejects(encryptPayload(new Uint8Array(1), new Uint8Array(64), new Uint8Array(16)));
  const receiver = createECDH("prime256v1");
  receiver.generateKeys();
  await assert.rejects(encryptPayload(new Uint8Array(5_000), new Uint8Array(receiver.getPublicKey()), new Uint8Array(16)));
});

test("the VAPID token is an ES256 JWT for the push service origin, verifiable with the public key", async () => {
  const vapid = createECDH("prime256v1");
  vapid.generateKeys();
  const publicKey = new Uint8Array(vapid.getPublicKey());
  const keys = {
    publicKey: base64UrlEncode(publicKey),
    privateKey: base64UrlEncode(new Uint8Array(vapid.getPrivateKey())),
    subject: "mailto:ops@example.com",
  };
  const now = Date.UTC(2026, 11, 19);
  const token = await vapidToken(keys, "https://fcm.googleapis.com", now);
  const [header, claims, signature] = token.split(".");
  const key = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: base64UrlEncode(publicKey.subarray(1, 33)), y: base64UrlEncode(publicKey.subarray(33)) },
    format: "jwk",
  });
  assert.ok(verify("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" }, base64UrlDecode(signature!)));
  assert.deepEqual(JSON.parse(Buffer.from(base64UrlDecode(claims!)).toString()), {
    aud: "https://fcm.googleapis.com",
    exp: now / 1_000 + 12 * 60 * 60,
    sub: "mailto:ops@example.com",
  });
});
