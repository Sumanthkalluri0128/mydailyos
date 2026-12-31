// Vegetarian, automatic protein: at most 1.6 g per kg and 30% of calories. A typed number is kept.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');

const base = { age: 28, sex: 'male', heightCm: 178, currentWeightKg: 80, activityLevel: 'moderate' };
const veg = (diet, goals = {}) => ({ ...base, dietPref: diet, goals: { bodyType: 'muscular', targetWeightKg: 85, ...goals } });

test('auto protein is capped for veg, vegan, jain and sattvic', () => {
  for (const d of ['veg', 'vegan', 'jain', 'sattvic']) {
    const T = E.resolveTargets(veg(d));
    assert.equal(T.macros.protein, 128, d);                        // 1.6 x 80, not 2.2 x 80 = 176
    assert.ok(T.macros.protein * 4 <= T.calories * 0.30, d);
  }
});
test('30% of calories also caps it, on a small budget and on a bigger training day', () => {
  const small = E.resolveTargets({ ...veg('veg', { targetWeightKg: 70, calorieMode: 'manual', calorieTarget: 1400 }) });
  assert.ok(small.macros.protein <= Math.floor((1400 * 0.30) / 4), String(small.macros.protein));
  assert.equal(E.resolveTargets(veg('veg'), { budget: 3600 }).macros.protein, 128);
});
test('non-veg, egg and unknown diets are unchanged', () => {
  for (const d of ['nonveg', 'egg', '', undefined]) assert.equal(E.resolveTargets(veg(d)).macros.protein, 176, String(d));
});
test('a typed number is kept', () => {
  const T = E.resolveTargets(veg('veg', { proteinTarget: 190 }));
  assert.equal(T.macros.protein, 190);
  assert.equal(T.proteinSource, 'custom');
});
