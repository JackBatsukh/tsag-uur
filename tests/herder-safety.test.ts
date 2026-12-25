import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEmergencyMessage,
  buildLivestockMessage,
  manualSmsHref,
  sightingTimeProblem,
  validateLivestockShare,
  validateMissingPersonDraft,
} from "../src/features/herder-mode/safety.ts";
import type { MissingLivestockDraft } from "../src/features/herder-mode/types.ts";

test("emergency preview is pure text and never claims automatic dispatch", () => {
  const message = buildEmergencyMessage({
    category: "vehicle",
    description: "Машин асахгүй, хоёр хүн байна",
    contactName: "Бат",
    latitude: "47.9184",
    longitude: "106.9177",
  });
  assert.match(message, /ЯАРАЛТАЙ ТУСЛАМЖ ХЭРЭГТЭЙ/);
  assert.match(message, /47\.91840, 106\.91770/);
  assert.doesNotMatch(message, /Ойролцоо/);
  assert.match(
    buildEmergencyMessage({ category: "stranded", description: "", contactName: "", latitude: "48.2", longitude: "99.9", placeLabel: "Тариат сумын төвөөс 4 км зүүн" }),
    /Ойролцоо: Тариат сумын төвөөс 4 км зүүн/,
  );
  assert.match(message, /автоматаар илгээгээгүй/);
  assert.equal(manualSmsHref(message).startsWith("sms:?body="), true);
});

test("emergency preview never turns an empty or invalid location into a real coordinate", () => {
  const base = {
    category: "stranded" as const,
    description: "",
    contactName: "",
  };
  assert.match(buildEmergencyMessage({ ...base, latitude: "", longitude: "" }), /Байршил: оруулаагүй/);
  assert.match(buildEmergencyMessage({ ...base, latitude: "91", longitude: "106" }), /Байршил: оруулаагүй/);
  assert.doesNotMatch(buildEmergencyMessage({ ...base, latitude: "", longitude: "" }), /0\.00000/);
});

test("livestock SMS needs only the essentials, no saved contacts", () => {
  const draft: MissingLivestockDraft = {
    species: "Адуу",
    count: "5",
    lastSeenTime: "2026-11-11T10:30",
    lastSeenPlace: "Хар-Ус баг",
    directionNote: "Баруун хойш",
    lastSeenLatitude: "47.9",
    lastSeenLongitude: "106.9",
    observedDirectionDegrees: "315",
    maxSearchKm: "20",
  };
  assert.deepEqual(validateLivestockShare(draft), []);
  assert.match(validateLivestockShare({ ...draft, count: "" }).join(" "), /тоог/);
  // A picked place alone is enough; the message names it with a short time.
  const picked = { ...draft, lastSeenPlace: "", lastSeenPlaceLabel: "Тариат сумын төвөөс 6 км зүүн" };
  assert.deepEqual(validateLivestockShare(picked), []);
  assert.match(buildLivestockMessage(picked), /Сүүлд харсан: Тариат сумын төвөөс 6 км зүүн, 11-11 10:30/);
  assert.match(buildLivestockMessage(picked, "сүүлд харсан газраас 4 км зүүн тийш"), /Байж магадгүй: сүүлд харсан газраас 4 км зүүн тийш \(тооцоо\)/);
  assert.doesNotMatch(buildLivestockMessage(picked), /Байж магадгүй/);
  assert.match(validateLivestockShare({ ...picked, lastSeenPlaceLabel: "" }).join(" "), /газраа сонгох/);
  // Saved people become the SMS recipients, each number kept readable.
  assert.equal(manualSmsHref("Сайн уу", "99112233,88112233"), "sms:99112233,88112233?body=%D0%A1%D0%B0%D0%B9%D0%BD%20%D1%83%D1%83");
});

test("missing-person local planner blocks unauthorized drafts", () => {
  const base = {
    identifyingDescription: "Бат нэртэй хүн",
    lastKnownPlace: "Хар-Ус баг",
    lastSeenTime: "2026-11-11T10:30",
    weatherNote: "Салхитай",
    coordinatorContact: "102",
    vulnerablePerson: false,
  };
  assert.match(validateMissingPersonDraft({ ...base, authorizationConfirmed: false }).join(" "), /зөвшөөрөл/);
  assert.deepEqual(validateMissingPersonDraft({ ...base, authorizationConfirmed: true }), []);
});

test("the last-seen time must fall within the 7-day weather archive", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(sightingTimeProblem("2026-12-08T02:00:00Z", now), null);
  assert.equal(sightingTimeProblem("2026-12-01T13:00:00Z", now), null);
  assert.match(sightingTimeProblem("2026-11-28T12:00:00Z", now) ?? "", /7 хоногоос өмнө/);
  assert.match(sightingTimeProblem("2026-12-08T15:00:00Z", now) ?? "", /ирээдүйд/);
  assert.match(sightingTimeProblem("", now) ?? "", /оруулна уу/);
});
