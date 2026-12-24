import assert from "node:assert/strict";
import test from "node:test";

import { defaultAlertPoints } from "../src/features/alerts/default-points.ts";

const field = (id: string, name: string, latitude: number, longitude: number) => ({
  id, name, location: { latitude, longitude, label: "Дархан" }, cropType: "wheat", plantingDate: null, maturity: "unknown",
});
const farmer = (fields: unknown[]) => JSON.stringify({ version: 2, fields, selectedFieldId: null, notes: [] });
const home = { latitude: 47.92, longitude: 106.95, label: "Баянзүрх" };

test("farmer alerts start from the saved fields, not only 'my location'", () => {
  assert.deepEqual(defaultAlertPoints("farmer", null, farmer([field("a", "Хойд талбай", 49.48765, 105.92345)])),
    [{ latitude: 49.48765, longitude: 105.92345, label: "Хойд талбай" }]);
  assert.deepEqual(defaultAlertPoints("farmer", home, farmer([field("a", "Хойд талбай", 49.48, 105.92)])).map((p) => p.label), ["Хойд талбай"]);
});

test("farmer fields at the same place count once and at most three are used", () => {
  const fields = [field("a", "A", 49.48, 105.92), field("b", "B", 49.481, 105.921), field("c", "C", 48, 106),
    field("d", "D", 47, 107), field("e", "E", 46, 108)];
  assert.deepEqual(defaultAlertPoints("farmer", null, farmer(fields)).map((p) => p.label), ["A", "C", "D"]);
});

test("without fields, or for other groups, the saved location is used", () => {
  assert.deepEqual(defaultAlertPoints("farmer", home, null), [home]);
  assert.deepEqual(defaultAlertPoints("farmer", home, farmer([{ ...field("a", "A", 1, 1), location: null }])), [home]);
  assert.deepEqual(defaultAlertPoints("herder", home, farmer([field("a", "A", 49, 105)])), [home]);
  assert.deepEqual(defaultAlertPoints("road", null, "not json"), []);
});
