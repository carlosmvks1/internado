import assert from "node:assert/strict";
import { test } from "node:test";
import { dayLabel, localToUtc, offsetMinutes, resolveDue } from "../src/time";

const TZ = "America/Tegucigalpa";

test("zona horaria: Tegucigalpa es UTC−6, también cerca de la medianoche UTC", () => {
  assert.equal(offsetMinutes(new Date("2026-12-05T23:59:00Z"), TZ), -360);
  assert.equal(offsetMinutes(new Date("2026-12-06T00:01:00Z"), TZ), -360);
  assert.equal(localToUtc({ y: 2026, m: 12, d: 5 }, "11:00", TZ).toISOString(), "2026-12-05T17:00:00.000Z");
  // 19:30 local del 5 = 01:30 UTC del 6
  assert.equal(localToUtc({ y: 2026, m: 12, d: 5 }, "19:30", TZ).toISOString(), "2026-12-06T01:30:00.000Z");
  assert.equal(localToUtc({ y: 2026, m: 12, d: 31 }, "23:00", TZ).toISOString(), "2027-01-01T05:00:00.000Z");
});

test("resolución de fecha: la próxima vez que llega esa hora", () => {
  const at0700 = new Date("2026-12-05T13:00:00Z"); // 07:00 local
  assert.deepEqual(resolveDue("11:00", at0700, TZ), { dueAt: new Date("2026-12-05T17:00:00Z"), rolled: false });
  const at2330 = new Date("2026-12-06T05:30:00Z"); // 23:30 local del 5
  assert.deepEqual(resolveDue("06:00", at2330, TZ), { dueAt: new Date("2026-12-06T12:00:00Z"), rolled: true });
  assert.deepEqual(resolveDue("10:00", at0700, TZ, { tomorrow: true }), {
    dueAt: new Date("2026-12-06T16:00:00Z"),
    rolled: false,
  });
});

test("etiqueta de día relativa a hoy en hora local", () => {
  const now = new Date("2026-12-06T05:30:00Z"); // 23:30 local del 5
  assert.equal(dayLabel(new Date("2026-12-06T04:00:00Z"), now, TZ), ""); // 22:00 local del 5
  assert.equal(dayLabel(new Date("2026-12-06T12:00:00Z"), now, TZ), "mañana");
  assert.equal(dayLabel(new Date("2026-12-04T17:00:00Z"), now, TZ), "ayer");
  assert.equal(dayLabel(new Date("2026-12-09T17:00:00Z"), now, TZ), "09/12");
});
