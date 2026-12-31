import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GOALS_FLAG, dailyFormOf, dailyChanges, bodyTypeEffects } from "./goalsHub.js";

const profile = { goals: { calorieMode: "auto", calorieTarget: 1800, proteinTarget: null, waterTargetMl: 3000, stepsTarget: 10000, exerciseMinutesTarget: 30 } };
const loaded = dailyFormOf(profile);
const change = (patch) => dailyChanges(loaded, { ...loaded, ...patch });
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("nothing typed, nothing sent", () => {
  assert.deepEqual(change({}), { goals: {}, checks: [], error: "" });
});

test("only the changed field is sent, and it is checked first", () => {
  assert.deepEqual(change({ water: "2500" }), { goals: { waterTargetMl: 2500 }, checks: [{ key: "water", field: "waterTargetMl", value: 2500 }], error: "" });
});

test("calories are sent only as the person's own number", () => {
  assert.deepEqual(change({ calories: "1500" }).goals, {});
  assert.deepEqual(change({ calorieMode: "manual" }).goals, { calorieMode: "manual", calorieTarget: 1800 });
  assert.equal(change({ calorieMode: "manual" }).checks[0].key, "calories");
});

test("blank protein goes back to automatic without a check", () => {
  const was = dailyFormOf({ goals: { proteinTarget: 140 } });
  assert.deepEqual(dailyChanges(was, { ...was, protein: "" }), { goals: { proteinTarget: null }, checks: [], error: "" });
});

test("a blank or impossible number stops the whole save", () => {
  for (const patch of [{ steps: "" }, { water: "abc" }, { exercise: "0" }, { exercise: "2000" }]) {
    const r = change({ protein: "120", ...patch });
    assert.ok(r.error, JSON.stringify(patch));
    assert.deepEqual(r.goals, {});
  }
});

test("body type preview says what will change, and never offers a weight target when underweight", () => {
  const lose = { ready: true, mode: "lose", goal: { targetWeightKg: 74, weeklyPaceKg: 0.5 }, steps: 9000, safety: [] };
  assert.match(bodyTypeEffects(lose).join(" "), /74 kg at 0\.5 kg/);
  assert.match(bodyTypeEffects({ ...lose, safety: [{ id: "underweight" }] }).join(" "), /removed/);
  assert.deepEqual(bodyTypeEffects({ ready: false }), []);
});

test("the hub is behind a flag that is off until the server turns it on", () => {
  assert.equal(GOALS_FLAG, "goals-hub");
  for (const f of ["../pages/GoalsPage.jsx", "../pages/ProfilePage.jsx", "../pages/BodyPlanPage.jsx", "../pages/WorkoutPlanPage.jsx", "../pages/FoodLogger.jsx", "../components/AppNav.jsx"]) {
    assert.match(src(f), /useFlag\(GOALS_FLAG, false\)/, f);
  }
});

test("the Goals screen only reads the gym log", () => {
  assert.doesNotMatch(src("../components/GoalsHub.jsx"), /\bsaveGoal\b|\bsetGym\b|\baddBody\b/);
});
