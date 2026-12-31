// Half-logged days must not lower maintenance. Pure tests: no database.
const test = require('node:test');
const assert = require('node:assert');
const { adaptiveMaintenance, maintenanceNeed } = require('../lib/adaptiveTdee');
const { weeklyDecision } = require('../lib/weeklyDecision');
const { expectedEnergy } = require('../lib/energy');
const { addDays } = require('../lib/dates');

const START = '2026-10-01';
const TARGET = 1800;
const FULL = 1860;                              // with this weight slope the true maintenance is 2360
const kgOn = (i) => 80 - (i * 500) / 7700;
const make = (n, row = () => ({})) => Array.from({ length: n }, (_, i) => ({
  date: addDays(START, i), calories: FULL, mealTypes: 3, complete: null, weightKg: kgOn(i), weighIn: true, ...row(i),
}));
const run = (days, o = {}) => adaptiveMaintenance(days, 2300, { target: TARGET, ...o });
const near = (got, want) => assert.ok(Math.abs(got - want) <= 20, `estimate ${got}, wanted about ${want}`);

test('full logging: maintenance is learned from every day', () => {
  const r = run(make(35));
  near(r.estimate, 2360);
  assert.equal(r.loggedDays, 35);
  assert.equal(r.confidence, 'high');
});

test('alternating half days (old data): they are not counted, maintenance does not fall and is not "high"', () => {
  const r = run(make(35, (i) => (i % 2 ? { calories: FULL / 2, mealTypes: 2 } : {})));
  near(r.estimate, 2360);
  assert.equal(r.loggedDays, 18);
  assert.notEqual(r.confidence, 'high');
});

test('alternating half days (with the tick): only ticked days are learned from, even when the half day looks plausible', () => {
  const r = run(make(35, (i) => (i % 2 ? { calories: FULL * 0.7 } : { complete: true })), { tickSince: START });
  near(r.estimate, 2360);
  assert.equal(r.loggedDays, 18);
});

test('old data without the tick needs 2 meal types AND 60% of the target', () => {
  const odd = [{ mealTypes: 1, calories: 1700 }, { mealTypes: 3, calories: TARGET * 0.6 - 1 }, { mealTypes: 2, calories: TARGET * 0.6 }];
  const need = maintenanceNeed(make(3, (i) => odd[i]), 2300, { target: TARGET });
  assert.equal(need.loggedDays, 9, 'only the third day counts: 9 of 10 still needed');
});

test('the tick wins over the guess, both ways; an empty ticked day is not food', () => {
  const rows = [{ complete: true, mealTypes: 1, calories: 700 }, { complete: false }, { complete: true, calories: 0, mealTypes: 0 }];
  assert.equal(maintenanceNeed(make(3, (i) => rows[i]), 2300, { target: TARGET, tickSince: START }).loggedDays, 9);
});

test('days from before the first tick still count by the old-data rule', () => {
  const r = run(make(35, (i) => (i >= 30 ? { complete: true } : {})), { tickSince: addDays(START, 30) });
  assert.equal(r.loggedDays, 35);
});

// A new diet: 1.5 kg of water leaves in the first two weeks, then the real trend.
const dietDays = (n) => make(n, (i) => ({ weightKg: kgOn(i) - Math.min(i, 13) * (1.5 / 13) }));

test('new fat-loss plan: the first 14 days are left out, so water does not inflate the estimate', () => {
  assert.ok(run(dietDays(35)).estimate > 2500, 'the water inflates it when nothing is left out');
  const r = run(dietDays(35), { dietStart: START });
  near(r.estimate, 2360);
  assert.equal(r.loggedDays, 21);
});

test('new fat-loss plan: no estimate inside the first 14 days', () => {
  assert.equal(run(dietDays(20), { dietStart: START }), null);
  assert.equal(maintenanceNeed(dietDays(14), 2300, { target: TARGET, dietStart: START }).loggedDays, 10);
});

const profile = { age: 30, sex: 'male', heightCm: 175, currentWeightKg: 80, activityLevel: 'moderate', dayTickSince: START,
  goals: { calorieMode: 'auto', targetWeightKg: 72, weeklyPaceKg: 0.5, stepsTarget: 8000 } };
const today = addDays(START, 20);

test('weekly decision uses the same definition and says how many more complete days are needed', () => {
  const t = expectedEnergy(profile).calorieTarget;
  const days = make(21, (i) => ({ calories: t, complete: i >= 16 ? true : null }));
  const d = weeklyDecision({ profile, days, today });
  assert.equal(d.action, 'NEED_FOOD_LOGS');
  assert.equal(d.metrics.foodDays14, 5);
  assert.match(d.messages[0], /3 more complete days/);
});

test('weekly decision still warns about under-eating when the low days do not count as complete', () => {
  const days = make(21, () => ({ calories: 900, mealTypes: 1 }));
  assert.equal(weeklyDecision({ profile: { ...profile, dayTickSince: '' }, days, today }).action, 'UNDER_EATING');
});
