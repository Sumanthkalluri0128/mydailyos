// The sedentary level already holds some walking: only steps above 3,000 a day earn food.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');

const sed = { age: 30, sex: 'male', heightCm: 175, currentWeightKg: 80, activityLevel: 'sedentary', goals: { targetWeightKg: 72 } };
const kcal = (steps) => E.stepCalories(steps, 80);
const bonus = (p, o) => E.dayBalance(p, o).bonus;

test('the first 3,000 steps earn nothing; only the steps above do', () => {
  assert.equal(bonus(sed, { steps: kcal(2000) }), 0);
  assert.equal(bonus(sed, { steps: kcal(3000) }), 0);
  assert.equal(bonus(sed, { steps: kcal(8000) }), Math.round((kcal(8000) - kcal(3000)) * 0.7));
});
test('a workout is still credited in full, and the burn shown is the real burn', () => {
  const b = E.dayBalance(sed, { workout: 300, steps: kcal(8000) });
  assert.equal(b.burned, 300 + kcal(8000));
  assert.equal(b.counted, kcal(3000));
  assert.equal(b.bonus, Math.round((b.burned - b.counted) * 0.7));
  assert.equal(bonus(sed, { workout: 300 }), 210);
});
test('a level whose allowance is already larger than 3,000 steps is unchanged', () => {
  const light = { ...sed, activityLevel: 'light' };
  const base = E.expectedEnergy(light).baselineActivityKcal;
  assert.ok(base > kcal(3000));
  assert.equal(bonus(light, { steps: kcal(12000) }), Math.round((kcal(12000) - base) * 0.7));
});
test('a slightly higher automatic level never earns more than sedentary for the same day', () => {
  const auto = { ...sed, activityMode: 'auto', autoActivity: { multiplier: 1.22 } };
  assert.ok(bonus(auto, { steps: kcal(8000) }) <= bonus(sed, { steps: kcal(8000) }));
});
