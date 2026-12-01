import test from "node:test";
import assert from "node:assert/strict";
import { mergeWorkouts, muscleReport, compare, weekBars, periodBounds, previousAnchor, within } from "./muscleProgress.js";
import { FIGURE, FIGURE_REGION_IDS, figureFills } from "./bodyFigure.js";
import { REGIONS } from "./muscleMap.js";

const w = (id, date, ex, extra = {}) => ({ id, date, minutes: 30, kcal: 100, startedAt: 1, exercises: ex, ...extra });
const sq = (n = 3) => ({ id: "bs", name: "Barbell Squat", sets: Array.from({ length: n }, () => ({ r: 8, w: 30, tk: 30, done: true })) });

test("a workout only the server has is shown, and one both have is counted once (the device copy wins)", () => {
  const all = mergeWorkouts([w("a", "2026-11-30", [sq()])], [w("a", "2026-11-30", []), w("b", "2026-11-29", [sq(2)])]);
  assert.deepEqual(all.map((x) => [x.id, x.from]), [["a", "device"], ["b", "server"]]);
  assert.equal(all[0].exercises.length, 1);
});
test("a deleted workout does not come back from the server", () => {
  assert.equal(mergeWorkouts([], [w("b", "2026-11-29", [sq()])], { hidden: ["b"] }).length, 0);
});
test("periods: week is Monday to Sunday, month is the calendar month, all time has no bounds", () => {
  assert.deepEqual(periodBounds("week", "2026-12-01"), { from: "2026-11-30", to: "2026-12-06" });
  assert.deepEqual(periodBounds("month", "2026-12-15"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(periodBounds("all", "2026-12-01"), null);
  assert.equal(previousAnchor("week", "2026-12-01"), "2026-11-23");
  assert.equal(previousAnchor("month", "2026-01-15"), "2025-12-01");
  assert.equal(within([w("a", "2026-11-30", [])], periodBounds("week", "2026-12-01")).length, 1);
});
test("squats light up the legs and glutes; untouched groups are listed", () => {
  const r = muscleReport([w("a", "2026-11-30", [sq(4)])]);
  assert.ok(r.levels["quad-outer"] && r.levels["quad-outer"].level === "primary");
  assert.equal(r.levels["quad-outer"].sets, 4);
  assert.ok(r.untrained.includes("Chest"));
  assert.equal(r.sets, 4);
});

test("secondary involvement is not mislabeled as untrained", () => {
  const r = muscleReport([w("mix", "2026-11-30", [
    { id: "plank", name: "Plank", cat: "core", sets: [{ r: 30, w: 0, done: true }] },
    { id: "treadmill", name: "Treadmill walk", cat: "cardio", sets: [{ r: 20, w: 0, done: true }] },
  ])]);
  assert.ok(r.top.some((g) => g.label === "Core"));
  assert.ok(r.secondaryOnly.includes("Legs"));
  assert.ok(r.secondaryOnly.includes("Glutes"));
  assert.ok(!r.untrained.includes("Legs"));
  assert.ok(!r.untrained.includes("Glutes"));
  assert.ok(r.untrained.includes("Chest"));
});

test("an exercise the name rules do not know uses the muscles it was saved with", () => {
  const r = muscleReport([w("a", "2026-11-30", [{ id: "zz", name: "Zzz Mystery Move", muscles: ["lats"], sets: [{ r: 10, w: 5, tk: 5, done: true }] }])]);
  assert.equal(r.levels.lats.level, "primary");
});
test("compare gives the change and no percentage when there was nothing before", () => {
  const c = compare([w("a", "2026-11-30", [sq(3)])], []);
  assert.equal(c.workouts.pct, null);
  assert.equal(c.volume.now, 720);
  assert.equal(compare([w("a", "d", [sq(3)]), w("b", "d", [sq(3)])], [w("c", "d", [sq(3)])]).workouts.pct, 100);
});
test("weekBars: 8 weeks, the current one last", () => {
  const b = weekBars([w("a", "2026-11-30", [sq(3)])], "2026-12-01", 8);
  assert.equal(b.length, 8);
  assert.equal(b[7].monday, "2026-11-30");
  assert.equal(b[7].workouts, 1);
});
test("the figure has a shape for every muscle region of the library, on the front or back", () => {
  assert.deepEqual(REGIONS.map((x) => x.id).filter((id) => !FIGURE_REGION_IDS.includes(id)), []);
  assert.deepEqual(FIGURE_REGION_IDS.filter((id) => !FIGURE.regions.some((r) => r.id === id)), []);
  assert.ok(FIGURE.regions.every((r) => r.shapes.length > 0 && r.shapes.every((shape) => typeof shape.d === "string" && shape.d.startsWith("M") && (shape.transform === undefined || typeof shape.transform === "string"))));
  assert.equal(FIGURE.viewBox, "0 0 960 1072");
  assert.equal(FIGURE.topInset, 72);
  assert.equal(FIGURE.sourceHeight, 1000);
  const f = figureFills({ lats: { level: "primary", sets: 6 }, calves: { level: "secondary", sets: 3 } });
  assert.equal(f.lats.worked, true); assert.equal(f.lats.fillOpacity, 0.48); assert.equal(f.hamstrings.worked, false); assert.equal(f.calves.fillOpacity, 0.42);
});

test("Daily range: one day's bounds, the day before, and a custom-plan exercise still lights its muscles", () => {
  assert.deepEqual(periodBounds("day", "2026-12-01"), { from: "2026-12-01", to: "2026-12-01" });
  assert.equal(previousAnchor("day", "2026-12-01"), "2026-11-30");
  assert.equal(previousAnchor("day", "2026-03-01"), "2026-02-28");
  // a custom exercise the phone had no name for (name = its id): the muscles saved with it are used
  const custom = w("c1", "2026-12-01", [{ id: "c-abc", name: "c-abc", muscles: ["biceps"], sets: [{ r: 10, w: 10, tk: 10, done: true }] }]);
  const other = w("c2", "2026-11-30", [sq()]);
  const day = within([custom, other], periodBounds("day", "2026-12-01"));
  assert.equal(day.length, 1);
  assert.equal(muscleReport(day).levels.biceps.level, "primary");
});
