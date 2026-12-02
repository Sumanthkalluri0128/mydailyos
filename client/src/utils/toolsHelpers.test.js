import test from "node:test";
import assert from "node:assert/strict";
import { cleanBarcode, fastProgress, groupUpcoming, mealKcal, recordLine } from "./toolsHelpers.js";

test("barcode: digits only, 6-14 long, spaces and dashes ignored", () => {
  assert.equal(cleanBarcode("8901 234-567890"), "8901234567890");
  assert.equal(cleanBarcode("12345"), "");
  assert.equal(cleanBarcode("12ab5678"), "");
  assert.equal(cleanBarcode(""), "");
});
test("fast progress: hours, percent, reached, time left", () => {
  const now = Date.parse("2026-01-02T08:00:00Z");
  const p = fastProgress({ startedAt: "2026-01-01T20:00:00Z", targetHours: 16 }, now);
  assert.deepEqual([p.hours, p.pct, p.reached, p.left], [12, 75, false, 4]);
  assert.equal(fastProgress({ startedAt: "2026-01-01T00:00:00Z", targetHours: 16 }, now).pct, 100);
  assert.equal(fastProgress(null), null);
});
test("upcoming tasks are grouped by day in order", () => {
  const g = groupUpcoming([{ date: "2026-01-02", title: "a" }, { date: "2026-01-02", title: "b" }, { date: "2026-01-03", title: "c" }]);
  assert.deepEqual(g.map((x) => [x.date, x.tasks.length]), [["2026-01-02", 2], ["2026-01-03", 1]]);
});
test("saved meal kcal adds the items; record line reads well", () => {
  assert.equal(mealKcal({ items: [{ calories: 100.4 }, { calories: 50 }, {}] }), 150);
  assert.equal(recordLine({ bestWeightKg: 100, bestWeightReps: 5, best1RM: 116.7 }), "100 kg × 5 · est. 1RM 116.7 kg");
});
