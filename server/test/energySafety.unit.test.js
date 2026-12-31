// Safety rules in the calorie engine: protected people never get a target below maintenance. Pure: no database.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const Q = require('../lib/planQuestions');
const { adjustCoreForSafety } = require('../lib/planContextPure');
const { weeklyDecision, calorieChange } = require('../lib/weeklyDecision');
const { calorieChangeGain } = require('../lib/coachGain');
const { eventAdvice } = require('../lib/northStar');

const BEFORE = {"weightKg":80,"bmr":1749,"tdee":2711,"formulaTdee":2711,"measuredTdee":false,"measuredWeight":0,"measuredRatio":null,"direction":"lose","pace":0.5,"paceAsked":0.5,"paceCapped":false,"nearGoalEasing":false,"goalRamp":1,"gap":550,"atFloor":false,"autoTarget":2160,"mode":"auto","calorieTarget":2160,"baselineActivityKcal":612};
const person = (over = {}, goals = {}) => ({ age: 30, sex: 'female', heightCm: 170, currentWeightKg: 70, activityLevel: 'light', ...over, goals: { targetWeightKg: 60, weeklyPaceKg: 0.5, ...goals } });
function held(p, reason) {
  const e = E.expectedEnergy(p);
  assert.ok(e.calorieTarget >= e.tdee, `${e.calorieTarget} is below maintenance ${e.tdee}`);
  assert.equal(e.direction, 'maintain');
  assert.equal(e.reason, reason);
  assert.ok(E.calorieFloorOf(p) >= e.tdee, 'the floor every cut path respects is maintenance');
  return e;
}

test('a 15-year-old gets no deficit', () => { held(person({ age: 15 }), 'under18'); });

test('170 cm / 50 kg with goal 44 kg: no loss is planned', () => {
  const p = person({ currentWeightKg: 50 }, { targetWeightKg: 44 });
  held(p, 'underweight');
  assert.equal(E.resolveTargets(p).weeksToGoal, null);
});

test('a pregnant user is held at maintenance and told it may not be enough', () => {
  const p = person({ healthFlags: ['pregnant'] });
  held(p, 'pregnant');
  assert.match(E.safetyNotice(p).text, /may not be enough/);
  assert.match(E.safetyNotice(p).text, /doctor or dietitian/);
});

test('breastfeeding and medical flags too', () => {
  held(person({ healthFlags: ['breastfeeding'] }), 'breastfeeding');
  held(person({ healthFlags: ['kidney'] }), 'medical');
});

test('a manual target below maintenance is raised to maintenance', () => {
  const p = person({ healthFlags: ['pregnant'] }, { calorieMode: 'manual', calorieTarget: 1200 });
  assert.equal(held(p, 'pregnant').mode, 'manual');
  assert.equal(E.dailyTarget(p), E.expectedEnergy(p).autoTarget);
});

test('a low measured maintenance never lowers a protected person below the formula', () => {
  const p = person({ age: 15, measuredTdee: { ratio: 0.8, confidence: 'high' } });
  assert.ok(E.dailyTarget(p) >= E.expectedEnergy(p).formulaTdee);
});

test('a healthy adult with a goal under BMI 18.5 only loses to the healthy line', () => {
  const p = person({ currentWeightKg: 53.6 }, { targetWeightKg: 45 });
  const e = E.expectedEnergy(p);
  assert.equal(e.direction, 'maintain');
  assert.equal(e.reason, 'goal-below-healthy');
  assert.ok(E.dailyTarget({ ...p, goals: { ...p.goals, calorieMode: 'manual', calorieTarget: 1200 } }) >= e.tdee);
});

test('a healthy adult result does not change', () => {
  const p = { age: 30, sex: 'male', heightCm: 175, currentWeightKg: 80, activityLevel: 'moderate', goals: { targetWeightKg: 72, weeklyPaceKg: 0.5 } };
  const { reason, reasons, ...e } = E.expectedEnergy(p);
  assert.equal(reason ?? null, null);
  assert.deepEqual(e, BEFORE);
  assert.equal(E.safetyNotice(p), null);
});

test('meal plans and the coach never offer a protected person a cut', () => {
  const p = person({ healthFlags: ['pregnant'] });
  const e = E.expectedEnergy(p), floor = E.calorieFloorOf(p);
  const safety = Q.planSafety(p, {});
  assert.ok(safety.maintenanceOnly);
  const core = adjustCoreForSafety({ energy: e, floor, target: floor, profile: p, direction: 'maintain' }, safety);
  assert.ok(core.target >= e.tdee);
  assert.equal(calorieChange(e, e.calorieTarget, floor, -100), null);
  assert.equal(calorieChangeGain(e, e.calorieTarget, floor, -100), null);
  const d = weeklyDecision({ profile: p, days: [], today: '2026-12-29' });
  assert.equal(d.action, 'SAFETY_HOLD');
  assert.equal(d.apply, null);
  const ev = eventAdvice([{ title: 'Wedding', startDate: '2026-12-31', endDate: '2026-12-31' }], '2026-12-29', e.calorieTarget, floor);
  assert.equal(ev.adjust, 0);
});

test('an underweight adult who wants to gain still gets a surplus, and planSafety flags them', () => {
  const p = person({ currentWeightKg: 50 }, { targetWeightKg: 58 });
  const e = E.expectedEnergy(p), safety = Q.planSafety(p, {});
  assert.ok(e.calorieTarget > e.tdee);
  assert.ok(safety.reasons.includes('underweight'));
  assert.equal(adjustCoreForSafety({ energy: e, floor: E.calorieFloorOf(p), target: e.calorieTarget, profile: p, direction: 'gain' }, safety).target, e.calorieTarget);
});
