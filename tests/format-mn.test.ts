import assert from "node:assert/strict";
import test from "node:test";

import {
  formatMnCalendarDay,
  formatMnDateTimeMedium,
  formatMnDateTimeShort,
  formatMnTime, relativeDayTimeMn
} from "../src/lib/format-mn.ts";

// Node ships full Mongolian ICU data, so its mn-MN output is the reference the
// browser-independent formatters must reproduce exactly.
const instants = [
  "2026-06-15T07:05:00Z",
  "2026-01-01T00:00:00Z",
  "2026-12-31T16:59:00Z",
  "2026-03-08T23:30:00Z",
];

test("calendar day matches Node mn-MN for a full week", () => {
  for (let offset = 0; offset < 7; offset += 1) {
    const isoDate = `2026-06-${String(14 + offset).padStart(2, "0")}`;
    const expected = new Intl.DateTimeFormat("mn-MN", {
      timeZone: "Asia/Ulaanbaatar",
      month: "short",
      day: "numeric",
      weekday: "short",
    }).format(new Date(Date.parse(`${isoDate}T00:00:00+08:00`)));
    assert.equal(formatMnCalendarDay(isoDate), expected);
  }
  assert.equal(formatMnCalendarDay("not-a-date"), "not-a-date");
});

test("date-time formats match Node mn-MN across time zones", () => {
  for (const instant of instants) {
    const date = new Date(instant);
    for (const timeZone of ["UTC", "Asia/Ulaanbaatar", "Asia/Hovd"]) {
      assert.equal(
        formatMnDateTimeMedium(instant, timeZone),
        new Intl.DateTimeFormat("mn-MN", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date),
      );
      assert.equal(
        formatMnDateTimeShort(instant, timeZone),
        new Intl.DateTimeFormat("mn-MN", { dateStyle: "short", timeStyle: "short", timeZone }).format(date),
      );
      assert.equal(
        formatMnTime(instant, timeZone),
        new Intl.DateTimeFormat("mn-MN", { hour: "2-digit", minute: "2-digit", timeZone }).format(date),
      );
    }
  }
});

test("relativeDayTimeMn names near days by the Ulaanbaatar calendar", () => {
  const now = new Date("2026-12-21T15:30:00Z"); // 23:30 in Ulaanbaatar
  const zone = "Asia/Ulaanbaatar";
  assert.equal(relativeDayTimeMn("2026-12-21T06:00:00Z", now, zone), "өнөөдөр 14:00");
  assert.equal(relativeDayTimeMn("2026-12-21T16:00:00Z", now, zone), "маргааш 00:00");
  assert.equal(relativeDayTimeMn("2026-12-20T06:00:00Z", now, zone), "өчигдөр 14:00");
  assert.equal(relativeDayTimeMn("2026-12-31T19:00:00Z", now, zone), "1-р сарын 1 03:00");
});
