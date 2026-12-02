// Steps are counted in full next to a workout: nothing is taken off them (v86). No silent 70 kg.
import test from "node:test";
import assert from "node:assert/strict";
import { dayBalance, stepCalories, stepOverlapKcal, overlapMinutesOf, sessionKcalParts } from "./energy.js";

const profile = { sex: "male", age: 32, heightCm: 178, currentWeightKg: 78.7, activityLevel: "light", goals: { weeklyPaceKg: 0.5 } };

test("stepCalories: no real weight is null, zero steps is 0", () => {
  assert.equal(stepCalories(10000, 70), 350);
  assert.equal(stepCalories(1000, null), null);
  assert.equal(stepCalories(1000, undefined), null);
  assert.equal(stepCalories(0, null), 0);
});

test("overlapMinutesOf prefers the server's clock-based minutes and falls back to the total", () => {
  assert.equal(overlapMinutesOf({ overlapMinutes: 0, totalMinutes: 76 }), 0);
  assert.equal(overlapMinutesOf({ totalMinutes: 76 }), 76);
  assert.equal(overlapMinutesOf(undefined), 0);
});

test("steps are never taken off, whatever the workout minutes (logged sets or a timed 76 min walk)", () => {
  const steps = stepCalories(8000, 78.7);
  for (const m of [0, 76]) {
    const b = dayBalance(profile, { eaten: 2000, workout: 227, steps, workoutMinutes: m });
    assert.equal(b.stepOverlap, 0);
    assert.equal(b.burned, 227 + steps);
  }
  assert.equal(stepOverlapKcal(steps, 76, 78.7), 0);
});

test("sessionKcalParts: logged sets leave no leftover minutes; a session with no sets is charged by its minutes", () => {
  const sets = Array.from({ length: 25 }, () => ({ cat: "Strength", name: "Barbell Bench Press", unit: "reps", reps: 10 }));
  assert.equal(sessionKcalParts({ sets, kg: 78.7, countedMinutes: 76 }).leftoverMin, 0);
  assert.equal(sessionKcalParts({ sets: [], kg: 78.7, countedMinutes: 40 }).leftoverMin, 40);
});
