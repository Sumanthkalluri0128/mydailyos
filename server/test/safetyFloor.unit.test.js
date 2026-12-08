// Review items 1 and 2: the safe calorie floor holds for a hand-typed target, and a minor never gets a weight-loss deficit.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const { safetyReport } = require('../lib/safety');

const adult = (goals = {}, over = {}) => ({ currentWeightKg: 80, heightCm: 175, age: 30, sex: 'male', activityLevel: 'moderate', goals: { targetWeightKg: 70, ...goals }, ...over });
const teen = (goals = {}, over = {}) => ({ currentWeightKg: 70, heightCm: 170, age: 14, sex: 'male', activityLevel: 'moderate', goals: { targetWeightKg: 60, weeklyPaceKg: 0.5, ...goals }, ...over });

test('a typed 500 kcal target is raised to the safe floor and the safety report says so', () => {
  const p = adult({ calorieMode: 'manual', calorieTarget: 500 });
  const e = E.expectedEnergy(p);
  assert.equal(e.calorieTarget, 1500, 'men: 1,500 floor');
  assert.equal(e.manualAsked, 500); assert.equal(e.manualBelowFloor, true); assert.equal(e.floor, 1500);
  const flag = safetyReport({ profile: p }).flags.find((f) => f.id === 'manual-below-floor');
  assert.ok(flag); assert.match(flag.detail, /500/); assert.match(flag.detail, /1500/);
  assert.equal(E.dailyTarget(p), 1500);
});

test('the floor is 1,200 for everyone who is not male, and a typed floor of the person\'s own is honoured', () => {
  assert.equal(E.expectedEnergy(adult({ calorieMode: 'manual', calorieTarget: 900 }, { sex: 'female' })).calorieTarget, 1200);
  assert.equal(E.expectedEnergy(adult({ calorieMode: 'manual', calorieTarget: 1300, calorieFloor: 1400 })).calorieTarget, 1400);
});

test('a manual target at or above the floor is used as typed and raises no flag', () => {
  const p = adult({ calorieMode: 'manual', calorieTarget: 1800 });
  const e = E.expectedEnergy(p);
  assert.equal(e.calorieTarget, 1800); assert.equal(e.manualBelowFloor, false);
  assert.equal(safetyReport({ profile: p }).flags.some((f) => f.id === 'manual-below-floor'), false);
});

test('an old saved low target is raised even when the plan cannot be worked out (no weight yet)', () => {
  assert.equal(E.dailyTarget({ sex: 'male', goals: { calorieTarget: 500 } }), 1500);
  assert.equal(E.dailyTarget({ sex: 'male', goals: {} }) > 0, true);
});

test('under 18 with a loss goal: maintenance calories, no deficit, and the flag explains it', () => {
  const p = teen(); const e = E.expectedEnergy(p);
  assert.equal(E.isMinor(p), true);
  assert.equal(e.minorNoDeficit, true); assert.equal(e.gap, 0);
  assert.ok(Math.abs(e.calorieTarget - e.tdee) <= 1, `target ${e.calorieTarget} should equal maintenance ${e.tdee}`);
  const flag = safetyReport({ profile: p }).flags.find((f) => f.id === 'minor');
  assert.ok(flag); assert.match(flag.detail, /maintenance/);
});

test('under 18 the floor is never below 1,600, even for a typed or custom floor', () => {
  assert.equal(E.calorieFloorOf(teen({}, { sex: 'female' })), 1600);
  assert.equal(E.calorieFloorOf(teen({ calorieFloor: 1000 })), 1600);
  assert.equal(E.expectedEnergy(teen({ calorieMode: 'manual', calorieTarget: 1100 })).calorieTarget, 1600);
  assert.equal(E.calorieFloorOf(teen({ calorieFloor: 1900 })), 1900, 'a higher floor of their own is kept');
});

test('adults are unchanged: a loss goal still gives a deficit, and an unknown age is not treated as a minor', () => {
  const e = E.expectedEnergy(adult({ weeklyPaceKg: 0.5 }));
  assert.ok(e.gap > 0 && e.calorieTarget < e.tdee);
  assert.equal(E.isMinor({ age: undefined }), false); assert.equal(E.isMinor({ age: 18 }), false); assert.equal(E.isMinor({ age: 17 }), true);
});

// ---- "today" follows the caller's own date inside a request (review: the IST suspicion)
const D = require('../lib/dates');
const runWith = (header) => new Promise((resolve) => D.localDateMiddleware({ headers: header === undefined ? {} : { 'x-local-date': header } }, {}, () => resolve(D.todayUtc())));
test('todayUtc() uses the caller\'s X-Local-Date inside a request, but only when it is believable', async () => {
  const utc = D.toStr(new Date()); const tomorrow = D.addDays(utc, 1); const farAway = D.addDays(utc, 9);
  assert.equal(await runWith(tomorrow), tomorrow, 'IST after midnight: the caller is a day ahead of UTC');
  assert.equal(await runWith(utc), utc);
  assert.equal(await runWith(farAway), utc, 'a date more than a day away is ignored');
  assert.equal(await runWith('2026-02-30'), utc, 'an impossible date is ignored');
  assert.equal(await runWith('not a date'), utc);
  assert.equal(await runWith(undefined), utc);
  assert.equal(D.todayUtc(), utc, 'outside a request (scheduled jobs) it is the UTC date');
});
