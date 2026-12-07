import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  bearingDegrees,
  compassLabelMn,
  describePosition,
  distanceKm,
  foldMn,
  parsePlaces,
  placeTitle,
  searchPlaces,
} from "../src/features/location/places.ts";

// Small fixture in the file's row format: [nameMn, aimagMn, kind, lat, lon].
const FIXTURE = parsePlaces({
  places: [
    ["Улаанбаатар", "Улаанбаатар", 0, 47.9077, 106.8832],
    ["Цэцэрлэг", "Архангай", 1, 47.475, 101.4542],
    ["Мөрөн", "Хөвсгөл", 1, 49.6342, 100.1625],
    ["Тариат", "Архангай", 2, 48.16, 99.8756],
    ["Цэцэрлэг", "Хөвсгөл", 2, 49.5288, 97.7409],
    ["Баянгол", "Улаанбаатар", 3, 47.912, 106.86],
  ],
});

test("folding lets people type without Mongolian-only letters", () => {
  assert.equal(foldMn("Мөрөн"), foldMn("Морон"));
  assert.equal(foldMn("Үүрэг"), foldMn("уурэг"));
  assert.equal(foldMn("  Баян-Өлгий "), "баян олгии");
});

test("search ranks exact and prefix matches and bigger places first", () => {
  const results = searchPlaces(FIXTURE, "цэц");
  assert.deepEqual(results.map(placeTitle), ["Цэцэрлэг хот, Архангай", "Цэцэрлэг сум, Хөвсгөл"]);
  assert.equal(searchPlaces(FIXTURE, "морон")[0]?.name, "Мөрөн");
  assert.equal(searchPlaces(FIXTURE, "архангай").length, 2, "matches by aimag name too");
  assert.deepEqual(searchPlaces(FIXTURE, "   "), []);
  assert.deepEqual(searchPlaces(FIXTURE, "Лондон"), []);
});

test("distance and bearing match known values", () => {
  const ulaanbaatar = { latitude: 47.9077, longitude: 106.8832 };
  const tsetserleg = { latitude: 47.475, longitude: 101.4542 };
  const km = distanceKm(ulaanbaatar, tsetserleg);
  assert.ok(km > 400 && km < 415, `UB–Tsetserleg ${km} km`);
  assert.equal(compassLabelMn(bearingDegrees(ulaanbaatar, tsetserleg)), "баруун");
  assert.equal(compassLabelMn(bearingDegrees(tsetserleg, { latitude: 47.6, longitude: 101.6 })), "зүүн хойд");
});

test("a point is described from its nearest place with distance and direction", () => {
  // ~12 km north-east of Tsetserleg town.
  assert.equal(
    describePosition(FIXTURE, { latitude: 47.551, longitude: 101.567 }),
    "Цэцэрлэг хотоос 12 км зүүн хойд · Архангай",
  );
  assert.equal(describePosition(FIXTURE, { latitude: 48.165, longitude: 99.88 }), "Тариат сум, Архангай");
  assert.match(describePosition(FIXTURE, { latitude: 48.25, longitude: 99.9 }) ?? "", /^Тариат сумын төвөөс 10 км хойд · Архангай$/);
  assert.equal(describePosition(FIXTURE, { latitude: 47.95, longitude: 106.86 }), "Баянгол дүүргээс 4 км хойд");
  assert.equal(describePosition(FIXTURE, { latitude: 30, longitude: 60 }), null, "too far from any place");
});

test("the bundled place file is well-formed and covers aimag centres and soums", () => {
  const places = parsePlaces(JSON.parse(readFileSync(new URL("../public/data/places-mn.json", import.meta.url), "utf8")));
  assert.ok(places.length > 300);
  assert.equal(places.filter((place) => place.kind === 1).length, 21);
  for (const place of places) {
    assert.match(place.name, /[А-Яа-яӨөҮү]/, `${place.name} is Cyrillic`);
    assert.ok(place.latitude > 41 && place.latitude < 52.5 && place.longitude > 87 && place.longitude < 120.5, place.name);
  }
  assert.equal(searchPlaces(places, "Ховд")[0]?.name, "Ховд");
  assert.equal(searchPlaces(places, "Баянхонгор")[0]?.name, "Баянхонгор");
});
