// The limits added to the plan: deficit cap, passed goals, estimated body fat, doctor approval.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const { bodyPlan } = require('../lib/bodyPlan');

const man = (over = {}) => ({ age: 28, sex: 'male', heightCm: 175, currentWeightKg: 78, activityLevel: 'light', ...over });

test('a cut that has been passed holds, it does not turn into a gain', () => {
  const p = man({ goals: { targetWeightKg: 80, customTargetWeightKg: 80, targetDirection: 'lose' } });
  assert.equal(E.expectedEnergy(p).direction, 'maintain');
  assert.equal(bodyPlan({ profile: p, type: 'lean', fresh: true }).mode, 'recomp');
});
test('older profiles without a direction are read from the plan start weight', () => {
  assert.equal(E.expectedEnergy(man({ plan: { startKg: 90 }, goals: { targetWeightKg: 80 } })).direction, 'maintain');
});
test('a gain target that was meant as a gain still works', () => {
  assert.equal(E.expectedEnergy(man({ goals: { targetWeightKg: 82, targetDirection: 'gain' } })).direction, 'gain');
});
test('a planned cut is at most 25 % of maintenance', () => {
  const e = E.expectedEnergy({ ...man({ currentWeightKg: 120, activityLevel: 'sedentary' }), goals: { targetWeightKg: 80, weeklyPaceKg: 1 } });
  assert.ok(e.gap <= e.tdee * 0.25 + 1, `${e.gap} of ${e.tdee}`);
});
test('estimated body fat only sets a first step of about 5 %', () => {
  const r = bodyPlan({ profile: { age: 45, sex: 'female', heightCm: 150, currentWeightKg: 55, activityLevel: 'sedentary', goals: {} }, type: 'lean', fresh: true });
  assert.ok(r.goal.targetWeightKg >= 52, String(r.goal.targetWeightKg));
  assert.ok(r.safety.some((s) => s.id === 'first-step'));
});
test("a doctor's approval allows a gentle cut, only for the listed conditions", () => {
  const p = (healthFlags) => man({ currentWeightKg: 90, healthFlags, goals: { targetWeightKg: 75, weeklyPaceKg: 0.8 } });
  const ok = E.expectedEnergy(p(['diabetes', 'doctor_ok']));
  assert.equal(ok.direction, 'lose'); assert.ok(ok.pace <= 0.5);
  for (const flags of [['diabetes'], ['kidney', 'doctor_ok'], ['diabetes', 'other', 'doctor_ok'], ['pregnant', 'diabetes', 'doctor_ok']]) assert.equal(E.expectedEnergy(p(flags)).direction, 'maintain', flags.join());
  assert.deepEqual(E.toggleHealthFlag(['bp', 'doctor_ok'], 'thyroid'), ['bp', 'thyroid']);
});
