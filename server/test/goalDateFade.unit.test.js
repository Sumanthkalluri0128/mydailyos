// The goal date includes the near-goal fade: inside 1.5 kg the daily gap shrinks, so the last stretch takes longer than distance / pace.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');

// Week-by-week walk of the plan's own ramp, to check the closed formula against what expectedEnergy actually does.
const simulate = (fromKg, goalKg, pace) => {
  const p = { sex: 'male', age: 30, heightCm: 178, activityLevel: 'moderate', goals: { targetWeightKg: goalKg, weeklyPaceKg: pace } };
  let w = fromKg, days = 0;
  while (w - goalKg > 0.5 && days < 3000) { w -= (pace * E.expectedEnergy({ ...p, currentWeightKg: w }).goalRamp) / 7; days += 1; }
  return days / 7;
};

test('weeksToGoal counts the fade: 8 kg at 0.5 kg a week is 19 weeks, not 16', () => {
  assert.equal(E.weeksToGoal(80, 72, 0.5), 19);
  assert.ok(Math.abs(E.weeksToGoal(80, 72, 0.5) - simulate(80, 72, 0.5)) <= 1.5);
});
test('weightProgress.weeksLeft counts the same fade, losing and gaining', () => {
  assert.equal(E.weightProgress({ startKg: 80, currentKg: 80, targetKg: 72, paceKgPerWeek: 0.5 }).weeksLeft, 19);
  assert.equal(E.weightProgress({ startKg: 64, currentKg: 64, targetKg: 72, paceKgPerWeek: 0.5 }).weeksLeft, 19);
});
test('at the goal line: no number is lost and nothing is infinite', () => {
  assert.equal(E.weeksToGoal(80, 79.8, 0.5), null);
  assert.equal(E.weeksToGoal(72.45, 72, 0.5), 1);
  assert.equal(E.weightProgress({ startKg: 80, currentKg: 72, targetKg: 72 }).weeksLeft, 0);
  assert.equal(E.weightProgress({ startKg: 80, currentKg: 72.2, targetKg: 72 }).weeksLeft, 1);
});
