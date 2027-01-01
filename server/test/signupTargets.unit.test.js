// Date of birth, lean / bulk, and the person's own targets.
const test = require('node:test');
const assert = require('node:assert');
const { ageFromDob, ageNow } = require('../lib/energy');
const { bodyPlan } = require('../lib/bodyPlan');
const { parseUpdate } = require('../routes/profileRoutes');

const base = { sex: 'male', heightCm: 175, currentWeightKg: 75, activityLevel: 'moderate', dateOfBirth: '1996-06-15' };
const plan = (goals, extra = {}) => bodyPlan({ profile: { ...base, ...extra, goals }, type: 'athletic' });

test('age comes from the date of birth and turns over on the birthday', () => {
  assert.equal(ageFromDob('2000-06-15', Date.parse('2026-06-14T12:00:00Z')), 25);
  assert.equal(ageFromDob('2000-06-15', Date.parse('2026-06-15T12:00:00Z')), 26);
  assert.equal(ageFromDob('2001-02-31'), null);
  assert.equal(ageNow({ age: 50, dateOfBirth: '2000-01-01' }, Date.parse('2026-06-01')), 26);
  assert.equal(parseUpdate({ dateOfBirth: '1996-06-15' }).dateOfBirth, '1996-06-15');
  assert.throws(() => parseUpdate({ dateOfBirth: '2999-01-01' }));
});

test('lean and bulk decide the direction, and a typed target wins', () => {
  const lean = plan({ phase: 'lean' }, { currentWeightKg: 65 }), bulk = plan({ phase: 'bulk' }, { currentWeightKg: 65 });
  assert.equal(lean.mode, 'lose');
  assert.ok(lean.goal.targetWeightKg < 65);
  assert.equal(bulk.mode, 'build');
  assert.ok(bulk.goal.targetWeightKg > 65);
  assert.ok(bulk.calories > lean.calories);
  assert.equal(plan({ phase: 'lean', customTargetWeightKg: 70 }).goal.targetWeightKg, 70);
  assert.equal(plan({ phase: 'bulk', customTargetWeightKg: 80 }).goal.targetWeightKg, 80);
  assert.equal(plan({ phase: 'lean', customTargetWeightKg: 45 }).goal.targetWeightKg, 57, 'never under a healthy weight');
  assert.equal(plan({ phase: 'lean', customTargetWeightKg: 75 }).mode, 'recomp', 'reached: hold');
});

test('target measurements are predicted without any tape, and typed ones are kept', () => {
  const p = plan({ phase: 'lean', targetMeasures: { chest: 104 } });
  assert.equal(p.targets.length, 6);
  assert.ok(p.targets.every((t) => t.predicted > 0));
  const chest = p.targets.find((t) => t.type === 'chest');
  assert.equal(chest.target, 104);
  assert.equal(chest.custom, true);
  const measured = bodyPlan({ profile: { ...base, goals: { phase: 'lean', customTargetWeightKg: 70 } }, type: 'athletic', measures: { waist: 90 } });
  assert.equal(measured.targets.find((t) => t.type === 'waist').target, 84);
});
