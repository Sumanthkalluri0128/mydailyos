// One workout calorie model on the website: the shared energy.sessionKcal. These tests pin (1) the screenshot workout, (2) that the Gym log, the plan kit
// and the live workout all agree with it, and (3) that the "Workout complete" number is the number that gets saved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sessionKcal, sessionKcalParts, metFor, metForPace, setMinutes, setMet, estimateBurn, kitItemKcal, kitItemMinutes, doseMinutes } from "./energy.js";
import * as G from "./gymMath.js";
import { WARM, COOL, kitKcal, kitMinutes } from "./planKit.js";
import { finishActive, activeKcal, kcalInputs, estimateKcal } from "./workoutStore.js";

const fx = JSON.parse(readFileSync(new URL("./session-kcal-fixtures.json", import.meta.url), "utf8"));
const u = fx.userSession;

test("the screenshot workout is 227 kcal (was 416): fixture numbers", () => {
  const p = sessionKcalParts({ sets: u.sets, kg: u.kg, countedMinutes: u.countedMinutes });
  assert.equal(p.total, u.expect.total); assert.equal(p.setsKcal, u.expect.setsKcal); assert.equal(p.leftoverKcal, u.expect.leftoverKcal);
  assert.ok(p.total >= u.expect.range[0] && p.total <= u.expect.range[1]);
});

test("the Gym log and the shared model use the same MET, the same minutes per set and the same kcal", () => {
  const cats = ["Chest", "Legs", "Core", "Cardio", "Full Body", "", "Back"];
  const names = ["Barbell Bench Press", "Biceps Curl", "Plank", "Farmer Carry", "Kettlebell Swing", "Treadmill Run", "Walking", "Cable Crunch", "Stair Climber", "Yoga Flow", "Jump Rope", "Face Pull"];
  for (const unit of ["reps", "sec", "min"]) for (const cat of cats) for (const name of names) {
    assert.equal(metFor(cat, name, unit), G.metFor(cat, name, unit), `${cat}/${name}/${unit}`);
    for (const reps of [0, 1, 8, 30, 90]) assert.equal(setMinutes(unit, { reps }), G.setMinutes(unit, { reps }), `${unit} ${reps}`);
  }
  for (const pace of [3, 5.5, 6.5, 7.5, 10, 14]) for (const incline of [0, 3, 12]) assert.equal(metForPace(pace, incline), G.metForPace(pace, incline));
  assert.equal(setMet({ cat: "cardio", name: "Walking", unit: "min" }, { pace: 9, incline: 2 }), G.setMet({ cat: "cardio", name: "Walking", unit: "min" }, { pace: 9, incline: 2 }));
  // the same sets logged in the Gym log give the same rounded kcal as the sets part of the shared model
  const entry = (name, cat, unit, reps, n) => ({ name, cat, unit, sets: Array.from({ length: n }, () => ({ kg: 0, reps })) });
  const log = [entry("Barbell Bench Press", "Chest", "reps", 8, 3), entry("Lateral Raise", "Shoulders", "reps", 15, 4), entry("Plank", "Core", "sec", 45, 3), entry("Walking", "Cardio", "min", 20, 1)];
  const sets = log.flatMap((e) => e.sets.map((s) => ({ cat: e.cat, name: e.name, unit: e.unit, reps: s.reps })));
  const unrounded = sets.reduce((n, s) => n + estimateBurn(G.setMet({ cat: s.cat, name: s.name, unit: s.unit }, s), 78.7, G.setMinutes(s.unit, s)), 0);
  assert.equal(sessionKcal({ sets, kg: 78.7, countedMinutes: 0 }), Math.round(unrounded));
  const logged = log.reduce((n, e) => n + G.entryKcal(e, 78.7), 0);                 // the Gym log rounds each exercise: at most 1 kcal apart per exercise
  assert.ok(Math.abs(logged - Math.round(unrounded)) <= log.length, `${logged} vs ${Math.round(unrounded)}`);
});

test("the plan kit (warm-up / cool-down) and the shared model agree on dose minutes and kcal", () => {
  for (const k of [...WARM, ...COOL]) {
    assert.equal(kitItemMinutes({ dose: k.dose }), kitMinutes({ id: k.id, dose: k.dose }), k.id);
    assert.equal(Math.round(kitItemKcal({ dose: k.dose, met: k.met }, 78.7)), kitKcal({ id: k.id, dose: k.dose }, 78.7), k.id);
  }
  for (const d of ["3 min", "30 sec", "10 reps", "10 / side", "30 sec / side", "", "x"]) assert.equal(doseMinutes(d), kitMinutes({ dose: d }), d);
});

// a live workout built the way the web builds one: blocks of sets, ticked sets, warm-up checks
const day = (items, warm = []) => ({ id: "t", n: 1, title: "t", kind: "strength", blocks: [
  ...(warm.length ? [{ id: "warm", type: "check", items: warm }] : []),
  { id: "main", type: "sets", items },
] });
const base = (id, name, cat, timed = false) => ({ id, name, cat, timed, alts: [], targets: [], sets: 3, reps: "8", repsMin: 8, repsMax: 8, rest: 75 });
const live = (sets, extra = {}) => ({ id: "a", date: "2026-11-02", startedAt: 0, pausedMs: 0, pausedAt: 0, lastActiveAt: 0, sets, checks: {}, skipped: {}, modes: {}, ...extra });
const fixtureDay = () => {
  const items = [], sets = {};
  const add = (id, name, cat, n, reps) => { items.push(base(id, name, cat)); sets[id] = Array.from({ length: n }, () => ({ w: 0, r: reps, done: true })); };
  add("bench", "Barbell Bench Press", "Chest", 3, 8); add("lat", "Lat Pulldown", "Back", 3, 10); add("incdb", "Incline Dumbbell Press", "Chest", 3, 8);
  add("row", "Chest-Supported Row", "Back", 3, 10); add("shoulder", "Dumbbell Shoulder Press", "Shoulders", 2, 10); add("lat-raise", "Lateral Raise", "Shoulders", 4, 15);
  add("pushdown", "Triceps Pushdown", "Arms", 2, 12); add("curl", "Biceps Curl", "Arms", 2, 12); add("crunch", "Cable Crunch", "Core", 3, 15);
  return { d: day(items), sets };
};

test("live workout, web: the same 25 sets and 76 minutes give 227 kcal, and the summary number is the saved number", () => {
  const { d, sets } = fixtureDay();
  const a = live(sets);
  const now = 76 * 60000;
  assert.equal(activeKcal(a, d, { swaps: {}, weightKg: 78.7, now }), 227);
  const rec = finishActive(a, d, { swaps: {}, weightKg: 78.7, feel: "good", notes: "", now });
  assert.equal(rec.kcal, 227); assert.equal(rec.minutes, 76);
  assert.deepEqual(kcalInputs(a, d, {}).sets.length, 25);
  // the Workout complete tile reads finishActive(...).kcal for the same `now`: nothing else is computed
  assert.equal(finishActive(a, d, { swaps: {}, weightKg: 78.7, now }).kcal, activeKcal(a, d, { swaps: {}, weightKg: 78.7, now }));
});

test("live workout, web: only ticked sets count, a skipped exercise counts for nothing, a swap uses the alternative's name", () => {
  const { d, sets } = fixtureDay();
  sets.bench[2].done = false; sets.curl.forEach((s) => (s.done = false));
  const a = live(sets, { skipped: { crunch: true } });
  assert.equal(kcalInputs(a, d, {}).sets.length, 25 - 1 - 2 - 3);
  const f2 = fixtureDay();
  const d2 = { ...f2.d, blocks: d.blocks.map((b) => (b.type === "sets" ? { ...b, items: b.items.map((i) => (i.id === "lat-raise" ? { ...i, alts: [{ id: "alt", name: "Biceps Curl", cat: "Arms" }] } : i)) } : b)) };
  assert.equal(kcalInputs(live(f2.sets), d2, { "lat-raise": "alt" }).sets.filter((s) => s.name === "Biceps Curl").length, 4 + 2);
});

test("live workout, web: ticked warm-up and cool-down items count with their dose and MET; unticked ones do not", () => {
  const warm = [{ id: "w1", name: "Arm circles", dose: "3 min", met: 3.5 }, { id: "w2", name: "Typed move", dose: "1 min" }];
  const d = day([base("bench", "Barbell Bench Press", "Chest")], warm);
  const a = live({ bench: [{ w: 0, r: 8, done: true }] }, { checks: { w1: true } });
  const withKit = activeKcal(a, d, { swaps: {}, weightKg: 80, now: 20 * 60000 });
  const none = activeKcal(live({ bench: [{ w: 0, r: 8, done: true }] }), d, { swaps: {}, weightKg: 80, now: 20 * 60000 });
  assert.ok(withKit > 0 && none > 0);
  const burn = (met, min) => (Math.max(0, met - 1) * 3.5 * 80) / 200 * min;
  assert.equal(withKit, Math.round(burn(5, 1.4) + burn(3.5, 3) + (20 - 1.4 - 3) * burn(2, 1)));
  assert.equal(none, Math.round(burn(5, 1.4) + (20 - 1.4) * burn(2, 1)));
});

test("no body weight means no number (null from the model, 0 only at the very end), never a 70 kg guess", () => {
  const { d, sets } = fixtureDay();
  assert.equal(activeKcal(live(sets), d, { swaps: {}, weightKg: 0, now: 76 * 60000 }), null);
  assert.equal(activeKcal(live(sets), d, { swaps: {}, weightKg: undefined, now: 76 * 60000 }), null);
});

test("a workout left running and forgotten is counted only up to the last tap (the idle trim still applies to the leftover)", () => {
  const { d, sets } = fixtureDay();
  const a = live(sets, { lastActiveAt: 60 * 60000 });                    // last tap at 60 min, "finished" 5 hours later
  const forgotten = activeKcal(a, d, { swaps: {}, weightKg: 78.7, now: 6 * 3600 * 1000 });
  const onTime = activeKcal(live(sets, { lastActiveAt: 60 * 60000 }), d, { swaps: {}, weightKg: 78.7, now: 70 * 60000 });
  assert.equal(forgotten, onTime);                                       // 60 min + the 10 min grace = 70 min, not 360
});

test("the old flat helper is still exported for non-lifting callers but the finish path no longer uses it", () => {
  const { d, sets } = fixtureDay();
  const rec = finishActive(live(sets), d, { swaps: {}, weightKg: 78.7, now: 76 * 60000 });
  assert.notEqual(rec.kcal, estimateKcal({ kind: "strength" }, 76, 78.7));
});

import { sessionPayload } from "./unifiedPlan.js";
test("a Smart workout posts the number the summary showed, so History and the server entry agree", () => {
  const { d, sets } = fixtureDay();
  const rec = finishActive(live(sets), d, { swaps: {}, weightKg: 78.7, now: 76 * 60000 });
  assert.equal(sessionPayload(rec, { today: "2026-11-02" }).kcal, 227);
  assert.equal(sessionPayload({ ...rec, kcal: undefined }).kcal, undefined);
});
