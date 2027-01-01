const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../lib/energy');

test('sex and activity must be chosen', () => {
  assert.deepEqual(E.missingPlanChoices({ sex: '', activityLevel: '' }), ['sex', 'activity']);
  assert.deepEqual(E.missingPlanChoices({ sex: 'other', activityLevel: 'light' }), []);
});
test('every health option changes what expectedEnergy does', () => {
  const p = { age: 30, sex: 'female', heightCm: 165, currentWeightKg: 80, activityLevel: 'light', goals: { targetWeightKg: 65 } };
  for (const id of E.HEALTH_STEP_IDS.filter((x) => x !== 'doctor_ok')) assert.equal(E.expectedEnergy({ ...p, healthFlags: [id] }).direction, 'maintain', id);
  assert.deepEqual(E.toggleHealthFlag(['bp'], 'bp'), []);
  assert.deepEqual(E.toggleHealthFlag([], 'bp'), ['bp']);
});
test('new text exists in all four languages', () => {
  const load = (l) => require(`../../packages/shared/src/i18n/${l}.json`);
  const keys = Object.keys(load('en')).filter((k) => k.startsWith('safe.'));
  assert.ok(keys.length >= 20);
  for (const l of ['hi', 'ta', 'te']) for (const k of keys) assert.ok(load(l)[k], `${l} ${k}`);
});
