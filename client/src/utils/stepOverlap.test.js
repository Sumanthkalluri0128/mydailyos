// Steps during a workout (same rules as the server and the phone): logged-set workouts do not hide their steps, clock-based ones do; no silent 70 kg.
import test from "node:test";
import assert from "node:assert/strict";
import { dayBalance, stepCalories, stepOverlapKcal, overlapMinutesOf, estimateBurn, sessionKcalParts } from "./energy.js";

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

test("a 76 min logged-set workout keeps its ~105 kcal of steps; a timed 76 min walk still has the overlap taken off", () => {
  const steps = stepCalories(8000, 78.7);
  const sets = dayBalance(profile, { eaten: 2000, workout: 227, steps, workoutMinutes: overlapMinutesOf({ overlapMinutes: 0, totalMinutes: 76 }) });
  const timed = dayBalance(profile, { eaten: 2000, workout: 227, steps, workoutMinutes: overlapMinutesOf({ overlapMinutes: 76, totalMinutes: 76 }) });
  assert.equal(sets.stepOverlap, 0);
  assert.equal(timed.stepOverlap, Math.round(estimateBurn(2, 78.7, 76)));
});

test("sessionKcalParts: logged sets leave no leftover minutes; a session with no sets is charged by its minutes", () => {
  const sets = Array.from({ length: 25 }, () => ({ cat: "Strength", name: "Barbell Bench Press", unit: "reps", reps: 10 }));
  assert.equal(sessionKcalParts({ sets, kg: 78.7, countedMinutes: 76 }).leftoverMin, 0);
  assert.equal(sessionKcalParts({ sets: [], kg: 78.7, countedMinutes: 40 }).leftoverMin, 40);
  assert.equal(stepOverlapKcal(50, 76, 78.7), 50);
});
