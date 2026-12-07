import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPushMessage,
  parseStoredRecord,
  parseSubscribeRequest,
  subscriptionId,
} from "../src/features/alerts/push-subscription.ts";
import type { WeatherAlert } from "../src/features/alerts/alert-rules.ts";

const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
};

test("a valid request is stored with ~5 km rounded points and known types only", () => {
  const record = parseSubscribeRequest({
    subscription: SUBSCRIPTION,
    points: [{ latitude: 47.91834, longitude: 106.91711, label: "Улаанбаатар" }],
    types: ["road-snow", "herder-cold", "made-up", "road-snow"],
  }, new Date("2026-12-08T00:00:00Z"));
  assert.ok(!("error" in record));
  assert.deepEqual(record.points, [{ latitude: 47.9, longitude: 106.9, label: "Улаанбаатар" }]);
  assert.deepEqual(record.types, ["road-snow", "herder-cold"]);
  assert.equal(record.id, subscriptionId(SUBSCRIPTION.endpoint));
  assert.equal(record.id.length, 32);
});

test("bad endpoints, keys, points outside Mongolia and empty types are refused", () => {
  const base = { subscription: SUBSCRIPTION, points: [{ latitude: 47.9, longitude: 106.9 }], types: ["road-ice"] };
  assert.ok("error" in parseSubscribeRequest({ ...base, subscription: { ...SUBSCRIPTION, endpoint: "http://insecure.example" } }));
  assert.ok("error" in parseSubscribeRequest({ ...base, subscription: { ...SUBSCRIPTION, keys: { p256dh: "a b", auth: "x" } } }));
  assert.ok("error" in parseSubscribeRequest({ ...base, points: [{ latitude: 55.75, longitude: 37.6 }] }));
  assert.ok("error" in parseSubscribeRequest({ ...base, types: [] }));
});

test("at most three points are kept and stored records round-trip", () => {
  const points = Array.from({ length: 5 }, (_, index) => ({ latitude: 46 + index, longitude: 100 }));
  const record = parseSubscribeRequest({ subscription: SUBSCRIPTION, points, types: ["farm-frost"] });
  assert.ok(!("error" in record));
  assert.equal(record.points.length, 3);
  assert.deepEqual(parseStoredRecord(JSON.stringify(record)), record);
  assert.equal(parseStoredRecord("{not json"), null);
  assert.equal(parseStoredRecord(null), null);
});

test("one notification lists the alerts and says it is not official", () => {
  const alert = (type: WeatherAlert["type"], titleMn: string): WeatherAlert => ({
    type, titleMn, detailMn: "Дэлгэрэнгүй", startTime: "2026-12-08T06:00:00Z", endTime: "2026-12-08T09:00:00Z",
  });
  const point = { latitude: 47.9, longitude: 106.9, label: "Улаанбаатар" };
  const message = buildPushMessage([
    { alert: alert("herder-blizzard", "Цасан шуурга"), point },
    { alert: alert("road-snow", "Цас"), point },
  ]);
  assert.ok(message);
  assert.equal(message.title, "Цасан шуурга (+1)");
  assert.equal(message.url, "/herder");
  assert.match(message.body, /Улаанбаатар: Цасан шуурга/);
  assert.match(message.body, /албан ёсны сэрэмжлүүлэг биш/);
  assert.equal(buildPushMessage([]), null);
});
