// v84: steps taken during a workout. A logged-SET workout holds no walking between machines (its number ignores the clock), so those steps count in full;
// a clock-based workout (timed walk / run, or a session with no sets) already holds its walking, so the overlap is taken off. No silent 70 kg for steps.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');

const profile = { sex: 'male', age: 32, heightCm: 178, currentWeightKg: 78.7, activityLevel: 'light', goals: { weeklyPaceKg: 0.5 } };
const STEP_KCAL = E.stepCalories(8000, 78.7);

test('stepCalories: no real weight -> null (not 70 kg); zero steps -> 0; a real weight works as before', () => {
  assert.equal(E.stepCalories(10000, 70), 350);
  assert.equal(E.stepCalories(1000, null), null);
  assert.equal(E.stepCalories(1000, 0), null);
  assert.equal(E.stepCalories(1000, undefined), null);
  assert.equal(E.stepCalories(0, null), 0);
  assert.equal(E.stepCalories(-5, 70), 0);
});

test('overlapMinutesOf: the server\'s clock-based minutes win; an older server falls back to the total minutes', () => {
  assert.equal(E.overlapMinutesOf({ overlapMinutes: 0, totalMinutes: 76 }), 0);
  assert.equal(E.overlapMinutesOf({ overlapMinutes: 30, exerciseMinutes: 76 }), 30);
  assert.equal(E.overlapMinutesOf({ totalMinutes: 76 }), 76);
  assert.equal(E.overlapMinutesOf({ exerciseMinutes: 40 }), 40);
  assert.equal(E.overlapMinutesOf(null), 0);
  assert.equal(E.overlapMinutesOf({ overlapMinutes: 'x', totalMinutes: 5 }), 5);
});

test('the 76 min / 25 set workout at 78.7 kg: its steps are counted (the ~105 kcal are no longer lost); a timed walk of 76 min still has its overlap taken off', () => {
  const workout = 227;
  const sets = E.dayBalance(profile, { eaten: 2000, workout, steps: STEP_KCAL, workoutMinutes: E.overlapMinutesOf({ overlapMinutes: 0, totalMinutes: 76 }) });
  assert.equal(sets.stepOverlap, 0);
  assert.equal(sets.burned, workout + STEP_KCAL);
  const timed = E.dayBalance(profile, { eaten: 2000, workout, steps: STEP_KCAL, workoutMinutes: E.overlapMinutesOf({ overlapMinutes: 76, totalMinutes: 76 }) });
  assert.equal(timed.stepOverlap, Math.round(E.estimateBurn(2, 78.7, 76)));
  assert.ok(sets.burned - timed.burned >= 100, 'the old rule dropped about 105 kcal that were counted nowhere');
});

test('a workout with logged sets has no leftover minutes in sessionKcalParts: the comment, the model and the overlap now agree', () => {
  const sets = Array.from({ length: 25 }, () => ({ cat: 'Strength', name: 'Barbell Bench Press', unit: 'reps', reps: 10 }));
  const p = E.sessionKcalParts({ sets, kg: 78.7, countedMinutes: 76 });
  assert.equal(p.leftoverMin, 0);
  assert.equal(p.leftoverKcal, 0);
  const noSets = E.sessionKcalParts({ sets: [], kg: 78.7, countedMinutes: 40 });
  assert.equal(noSets.leftoverMin, 40, 'a session with no sets is charged by its minutes, so ITS walking is in the number');
});

test('unknown weight: no step calories, and the day budget does not invent any', () => {
  const noW = { ...profile, currentWeightKg: undefined };
  assert.equal(E.stepCalories(8000, noW.currentWeightKg), null);
  const b = E.dayBalance(noW, { eaten: 500, workout: 0, steps: E.stepCalories(8000, noW.currentWeightKg) });
  assert.ok(Number.isFinite(b.budget));
});
