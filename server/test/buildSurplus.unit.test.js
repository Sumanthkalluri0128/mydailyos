// Build mode: maintenance + 250 kcal through the ONE energy engine, with its safety stops.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const { bodyPlan } = require('../lib/bodyPlan');
const { weeklyDecision } = require('../lib/weeklyDecision');
const { shouldRefresh, signalsOf } = require('../lib/weeklyRefresh');
const { addDays } = require('../lib/dates');

const man = { sex: 'male', age: 30, heightCm: 175, currentWeightKg: 52, activityLevel: 'light', goals: {} };
const building = (over = {}, goals = {}) => ({ ...man, ...over, goals: { buildMode: true, weeklyPaceKg: E.BUILD_PACE_KG, ...goals } });
const kcalAt = (kg, extra = {}) => E.expectedEnergy(building({ currentWeightKg: kg, ...extra }));

test('the reported case: 52 kg, 175 cm, 30, light, muscular gets maintenance + 250', () => {
  const p = bodyPlan({ profile: man, type: 'muscular' });
  assert.equal(p.mode, 'build');
  assert.equal(p.calories, 2270);
  assert.ok(p.macros.protein >= 104, 'gain protein, at least 2 g/kg');
});

test('the engine gives the surplus to every reader, and weekly progress is not needed', () => {
  const e = E.expectedEnergy(building());
  assert.deepEqual([e.tdee, e.calorieTarget, e.direction, e.gap, e.nearGoalEasing], [2020, 2270, 'gain', 250, false]);
  assert.equal(E.resolveTargets(building()).calories, 2270);
  assert.equal(E.dayBalance(building(), {}).budget, 2270);
});

test('a small underweight adult still gets the full default 250', () => {
  const e = E.expectedEnergy(building({ sex: 'female', heightCm: 160, currentWeightKg: 40 }));
  assert.equal(e.calorieTarget - e.tdee >= 245 && e.calorieTarget - e.tdee <= 255, true, `${e.calorieTarget} - ${e.tdee}`);
});

test('no surplus for under-18s, pregnancy, breastfeeding or any medical flag, even when also underweight', () => {
  const cases = [{ age: 17 }, ...['pregnant', 'breastfeeding', ...E.MEDICAL_FLAGS].map((f) => ({ healthFlags: [f] }))];
  for (const c of cases) {
    for (const kg of [52, 65]) {
      const e = E.expectedEnergy(building({ ...c, currentWeightKg: kg }));
      assert.equal(e.direction, 'maintain', JSON.stringify(c));
      assert.equal(e.gap, 0);
      assert.ok(Math.abs(e.calorieTarget - e.tdee) <= 5, `${JSON.stringify(c)} ${e.calorieTarget} vs ${e.tdee}`);
    }
  }
  const under = E.expectedEnergy(building());
  assert.deepEqual([under.reasons, under.direction], [['underweight'], 'gain']);
});

test('the surplus stops at BMI 23 and asks for a review', () => {
  const below = kcalAt(70.4), at = kcalAt(70.5); // 175 cm: BMI 23 is 70.44 kg
  assert.equal(below.direction, 'gain');
  assert.equal(at.direction, 'maintain');
  assert.ok(Math.abs(at.calorieTarget - at.tdee) <= 5);
  assert.equal(at.reason, 'build-review');
  assert.match(E.safetyNotice(building({ currentWeightKg: 70.5 })).text, /BMI has reached 23/);
});

test('recomp stays at maintenance, also when previewed over a saved Build plan', () => {
  const lean = { ...man, currentWeightKg: 70 }; // muscular: body fat estimate is inside the band
  const fresh = bodyPlan({ profile: lean, type: 'balanced' });
  const e = E.expectedEnergy(lean);
  assert.equal(fresh.mode, 'recomp');
  assert.ok(Math.abs(fresh.calories - e.tdee) <= 5);
  const saved = { ...lean, goals: { buildMode: true, weeklyPaceKg: E.BUILD_PACE_KG, bodyType: 'muscular', bodyPlanStartedOn: '2026-12-01' } };
  assert.equal(bodyPlan({ profile: saved, type: 'balanced' }).calories, fresh.calories);
});

test('a goal weight the person sets wins over Build mode', () => {
  const e = E.expectedEnergy(building({ currentWeightKg: 80 }, { targetWeightKg: 72, weeklyPaceKg: 0.5 }));
  assert.equal(e.direction, 'lose');
});

test('a saved Build plan follows the live pace (the coach may have changed it); Save recalculates the default', () => {
  const saved = { ...man, currentWeightKg: 70, goals: { buildMode: true, weeklyPaceKg: 0.35, bodyType: 'muscular', bodyPlanStartedOn: '2026-12-01' } };
  const under = { ...saved, currentWeightKg: 52, goals: { ...saved.goals, weeklyPaceKg: 0.15 } };
  assert.equal(bodyPlan({ profile: under, type: 'muscular' }).calories, E.expectedEnergy(under).calorieTarget);
  assert.equal(bodyPlan({ profile: under, type: 'muscular', fresh: true }).calories, 2270);
});

const TODAY = '2026-12-29';
const history = (kg, kcal) => Array.from({ length: 14 }, (_, i) => ({ date: addDays(TODAY, i - 13), calories: kcal, steps: 8000, exerciseMinutes: 45, caloriesBurned: 200, weightKg: kg, weighIn: true }));

test('the weekly coach reads Build mode as a lean gain against the same target', () => {
  const d = weeklyDecision({ profile: building(), days: history(52, 2270), today: TODAY });
  assert.equal(d.metrics.target, 2270);
  assert.ok(!['SAFETY_HOLD', 'RECOMP_WORKING', 'DRIFT_UP', 'LADDER_STEPS', 'BUILD_REVIEW'].includes(d.action), d.action);
  assert.match(d.messages.join(' '), /0\.23/, 'judged against the planned gain');
});

test('at BMI 23 the coach asks for a review and offers no change', () => {
  const d = weeklyDecision({ profile: building({ currentWeightKg: 71 }), days: history(71, 2600), today: TODAY });
  assert.equal(d.action, 'BUILD_REVIEW');
  assert.equal(d.apply, null);
  assert.match(d.messages[0], /BMI has reached 23/);
});

test('a cached weekly decision is re-checked when the BMI review starts', () => {
  const prev = signalsOf({}), next = signalsOf({ buildReview: true });
  assert.deepEqual(shouldRefresh({ prev, next, decision: { action: 'ON_TRACK' }, today: TODAY }), { refresh: true, reason: 'build-review', adopt: false });
});

test('other screens agree: a planned gain is not reported as drift, and there are no over-day cuts', () => {
  const { detectPlateau } = require('../lib/plateau');
  const { analyseOverDays } = require('../lib/overEngine');
  const { targetsView } = require('../lib/simpleGoals');
  const weights = Array.from({ length: 8 }, (_, i) => ({ date: addDays(TODAY, i * 3 - 21), weightKg: 52 + i * 0.1 }));
  const p = detectPlateau({ weights, profile: building(), today: TODAY });
  assert.doesNotMatch(p.message, /creeping up|drifting/);
  assert.notEqual(p.status, 'drifting');
  const days = history(52, 3000).map((d) => ({ date: d.date, calories: d.calories, caloriesBurned: 0 }));
  assert.equal(analyseOverDays({ profile: building(), days, today: TODAY }).tier, analyseOverDays({ profile: { ...man, goals: { targetWeightKg: 60, weeklyPaceKg: 0.25 } }, days, today: TODAY }).tier);
  const e = E.expectedEnergy(building());
  const t = targetsView({ profile: building(), target: 2270, direction: 'gain', energy: e, floor: 1500 });
  assert.match(t.basic[0].why, /above maintenance/);
  assert.match(t.phase.why, /Build mode/);
});
