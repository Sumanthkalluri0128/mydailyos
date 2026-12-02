// Food earned from exercise: EXERCISE_CREDIT 0.7 x (burned - baseline), where burned = the ONE workout calorie model + the steps that are NOT already inside the workout.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const E = require('../lib/energy');
const fx = require('./fixtures/session-kcal-fixtures.json');

const light = { age: 30, sex: 'male', heightCm: 175, currentWeightKg: 78.7, activityLevel: 'light', goals: { targetWeightKg: 72 } };
const sedentary = { ...light, activityLevel: 'sedentary' };
const session = E.sessionKcal({ sets: fx.userSession.sets, kg: 78.7, countedMinutes: 76 });   // 115, the screenshot workout
const flat = Math.round((E.sessionMet('strength') - 1) * 3.5 * 78.7 / 200 * 76);               // what a flat MET 5 over 76 min said: 419

test('credit is 0.7 x (burn - baseline): the 76 min / 25 set session earns about 81 kcal of food on a sedentary plan, not ~293', () => {
  const b = E.dayBalance(sedentary, { workout: session });
  const base = E.expectedEnergy(sedentary).baselineActivityKcal;
  assert.equal(session, 115);
  assert.equal(base, 0);
  assert.equal(b.bonus, Math.round(0.7 * (session - base)));
  assert.equal(b.bonus, 81);
  assert.equal(E.dayBalance(sedentary, { workout: flat }).bonus, 293);   // the old inflated input
  assert.ok(b.bonus < 293 * 0.6);
});

test('with a baseline, only the activity ABOVE it is credited (EXERCISE_CREDIT 0.7 and the baseline subtraction are unchanged)', () => {
  const base = E.expectedEnergy(light).baselineActivityKcal;
  assert.ok(base > 0);
  const b = E.dayBalance(light, { workout: session });
  assert.equal(b.bonus, Math.max(0, Math.round((session - base) * E.EXERCISE_CREDIT)));
  assert.equal(E.EXERCISE_CREDIT, 0.7);
  assert.equal(b.budget, b.target + b.bonus);
  assert.equal(E.dayBalance(light, { workout: 0 }).bonus, 0);
});

test('steps taken during a logged workout are not counted twice', () => {
  const stepK = E.stepCalories(6000, 78.7);                                  // 236 kcal
  const overlap = E.stepOverlapKcal(stepK, 76, 78.7);                        // at most 76 min x MET 2
  assert.equal(overlap, Math.round(E.estimateBurn(2, 78.7, 76)));
  assert.equal(overlap, 105);
  const raw = E.dayBalance(sedentary, { workout: session, steps: stepK });
  const fixed = E.dayBalance(sedentary, { workout: session, steps: stepK, workoutMinutes: 76 });
  assert.equal(raw.burned, 115 + 236); assert.equal(raw.stepOverlap, 0);     // no minutes passed: exactly the old behaviour
  assert.equal(fixed.burned, 115 + 236 - 105); assert.equal(fixed.stepOverlap, 105);
  assert.equal(fixed.bonus, Math.round(0.7 * (115 + 236 - 105)));
  assert.ok(fixed.bonus < raw.bonus);
  assert.ok(fixed.burned >= session);                                         // the workout itself is never reduced
});

test('the overlap is bounded: never more than the steps, never more than the workout minutes at MET 2, and nothing without a weight or minutes', () => {
  assert.equal(E.stepOverlapKcal(50, 76, 78.7), 50);                          // few steps: only those
  assert.equal(E.stepOverlapKcal(236, 10, 78.7), Math.round(E.estimateBurn(2, 78.7, 10)));   // a short workout: only its minutes
  for (const [s, m, w] of [[0, 60, 80], [200, 0, 80], [200, 60, 0], [200, 60, undefined], [NaN, 60, 80], [200, -5, 80]]) assert.equal(E.stepOverlapKcal(s, m, w), 0, `${s} ${m} ${w}`);
  const p = { ...light, currentWeightKg: 0 };
  assert.equal(E.dayBalance(p, { workout: 100, steps: 100, workoutMinutes: 60 }).stepOverlap, 0);
});

test('web and server give the same burned / bonus / budget for the same day (web copy of dayBalance)', async () => {
  const web = await import(pathToFileURL(path.join(__dirname, '../../client/src/utils/energy.js')).href);
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1500; i++) {
    const p = { ...light, currentWeightKg: 55 + rnd() * 50, activityLevel: ['sedentary', 'light', 'moderate'][Math.floor(rnd() * 3)] };
    const inp = { eaten: Math.floor(rnd() * 3000), workout: Math.floor(rnd() * 600), steps: Math.floor(rnd() * 500), workoutMinutes: Math.floor(rnd() * 120), extra: rnd() < 0.2 ? 300 : 0 };
    assert.equal(JSON.stringify(web.dayBalance(p, inp)), JSON.stringify(E.dayBalance(p, inp)), `case ${i}`);
  }
});

test('every screen and endpoint that adds steps to a day passes the day\'s workout minutes (source guard over the web client and server)', () => {
  const root = path.join(__dirname, '..', '..');
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (!['node_modules', 'test'].includes(f.name)) walk(p); } else if (/\.(js|jsx)$/.test(f.name) && !/\.test\./.test(f.name) && !/energy\.js$/.test(f.name)) files.push(p); } };
  walk(path.join(root, 'server')); walk(path.join(root, 'client', 'src'));
  const bad = []; let seen = 0;
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    let at = t.indexOf('dayBalance(');
    while (at >= 0) {
      let depth = 0, i = at + 'dayBalance'.length;
      for (; i < t.length; i++) { if (t[i] === '(') depth++; else if (t[i] === ')' && --depth === 0) break; }
      const call = t.slice(at, i + 1);                                       // the whole call, nested brackets included
      at = t.indexOf('dayBalance(', i);
      if (/steps:\s*0\b/.test(call) || !/steps:/.test(call)) continue;      // a call that leaves steps out entirely (history views) is a separate question
      seen++;
      if (!/workoutMinutes/.test(call)) bad.push(path.relative(root, f));
    }
  }
  assert.ok(seen >= 4, `only ${seen} calls with steps found`);   // the server callers now go through lib/dayBudget.js (test/dayBudget.unit.test.js guards them)
  assert.deepEqual(bad, []);
});
