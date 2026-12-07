import assert from "node:assert/strict";
import test from "node:test";

import {
  confidenceLabelMn,
  formatAgeMn,
  isFirmsCsv,
  isNearMongolia,
  normalizeFirmsCsv,
} from "../src/features/fire/firms.ts";

test("FIRMS CSV keeps UTC time, FRP, day/night and the satellite", () => {
  const csv = [
    "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight",
    "47.1234,105.5678,330.1,0.4,0.5,2026-11-11,425,N20,VIIRS,n,2.0NRT,290.1,4.7,D",
    "bad,row,,,,,,,,,,,,",
  ].join("\n");
  const hotspots = normalizeFirmsCsv(csv);
  assert.equal(hotspots.length, 1);
  const [hotspot] = hotspots;
  assert.ok(hotspot);
  assert.equal(hotspot.source, "NASA FIRMS");
  assert.equal(hotspot.detectedAt, "2026-11-11T04:25:00.000Z");
  assert.equal(hotspot.satellite, "N20");
  assert.equal(hotspot.frpMw, 4.7);
  assert.equal(hotspot.dayNight, "D");
});

test("an error answer is not mistaken for data", () => {
  assert.equal(isFirmsCsv("Invalid MAP_KEY."), false);
  assert.equal(isFirmsCsv("latitude,longitude,acq_date\n"), true);
  assert.deepEqual(normalizeFirmsCsv("Invalid MAP_KEY."), []);
});

test("Mongolia filter: inside, near the border, and far outside", () => {
  assert.equal(isNearMongolia(47.92, 106.92), true, "Ulaanbaatar");
  assert.equal(isNearMongolia(43.65, 111.98), true, "Zamyn-Uud on the border");
  assert.equal(isNearMongolia(50.25, 106.45), true, "Kyakhta, just across the northern border");
  assert.equal(isNearMongolia(39.9, 116.4), false, "Beijing");
  assert.equal(isNearMongolia(52.29, 104.3), false, "Irkutsk");
  assert.equal(isNearMongolia(43.8, 87.6), false, "Urumqi");
  // Inner Mongolia, China: inside the old bounding box, ~150 km from the border.
  assert.equal(isNearMongolia(42.0, 113.0), false, "Inner Mongolia");
});

test("age and confidence read in Mongolian", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(formatAgeMn("2026-12-08T11:15:00Z", now), "45 минутын өмнө");
  assert.equal(formatAgeMn("2026-12-08T09:00:00Z", now), "3 цагийн өмнө");
  assert.equal(formatAgeMn("2026-12-07T08:00:00Z", now), "1 өдөр 4 цагийн өмнө");
  assert.equal(confidenceLabelMn("h"), "өндөр");
  assert.equal(confidenceLabelMn("n"), "дунд");
  assert.equal(confidenceLabelMn("l"), "бага");
  assert.equal(confidenceLabelMn("85"), "өндөр");
  assert.equal(confidenceLabelMn("unknown"), "тодорхойгүй");
});
