// "Fresh start" (v88): POST /api/account/fresh-start resets what is DERIVED and never touches a log.
// Needs a MongoDB (see test/helpers/mongo.js); skipped with a clear message when none is available.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

const RESET = '2026-12-10';      // the day the person presses "Fresh start"
const TODAY = '2026-12-14';
let server, base, mongoose, M, users = {}, tokens = {};

async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { ...json, status: res.status };   // the HTTP status wins: some bodies carry their own `status` ("insufficient")
}
const dates = (from, to) => { const out = []; for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to; d = new Date(d.getTime() + 86400000)) out.push(d.toISOString().slice(0, 10)); return out; };
const LOGS = ['FoodLog', 'ActivityLog', 'WaterLog', 'WeightLog', 'HealthLog', 'HabitLog', 'Task', 'LiftEntry', 'BodyPlanSession', 'SyncRecord', 'Recipe', 'SavedMeal', 'Food', 'CustomPlanSet', 'PlanTemplate', 'Medicine', 'MedLog', 'Fast'];
const counts = async (uid) => Object.fromEntries(await Promise.all(LOGS.map(async (n) => [n, await require(`../models/${n}`).countDocuments({ userId: uid })])));
const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'updatedAt' || k === 'createdAt' || k === '__v' ? undefined : v)));

async function addLogs(uid, ds, { kg0 = 90 } = {}) {
  const foodId = new mongoose.Types.ObjectId();
  for (const [i, date] of ds.entries()) {
    await M.FoodLog.create({ userId: uid, foodId, date, mealType: 'lunch', foodName: 'Dal rice', baseServingSize: 1, servingUnit: 'serving', consumedQuantity: 1, servings: 1, nutritionPerServing: { calories: 2300 - (i % 4) * 100, protein: 90 }, nutritionTotal: { calories: 2300 - (i % 4) * 100, protein: 90 } });
    await M.WaterLog.create({ userId: uid, date, amountMl: 3100 });
    if (i % 2 === 0) await M.WeightLog.create({ userId: uid, date, weightKg: kg0 - i * 0.1 });
    if (i % 3 === 0) await M.HealthLog.create({ userId: uid, type: 'sleep', date, value: 7 });
    if (i % 3 === 0) await M.ActivityLog.create({ userId: uid, activityId: new mongoose.Types.ObjectId(), date, activityName: 'Bench press', category: 'strength', durationMinutes: 40, weightKg: 80, met: 5, caloriesBurned: 250, sets: [{ reps: 8, weightKg: 40 }] });
  }
}

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  M = Object.fromEntries(['User', 'Profile', 'CoachState', 'Goal', 'WorkoutPlanItem', 'MealPlan', 'TrainingProgram', 'FoodLog', 'WaterLog', 'WeightLog', 'HealthLog', 'ActivityLog'].map((n) => [n, require(`../models/${n}`)]));
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const k of ['a', 'b', 'c']) {
    const r = await call(null, 'POST', '/api/auth/signup', { name: k, email: `${k}-fresh@test.dev`, password: 'password123' });
    tokens[k] = r.token; users[k] = (await M.User.findOne({ email: `${k}-fresh@test.dev` }))._id;
  }
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

async function seedDerived(uid) {
  await M.Profile.updateOne({ userId: uid }, { $set: {
    age: 30, sex: 'male', heightCm: 178, currentWeightKg: 88, activityLevel: 'light', onboarded: true,
    'plan.active': true, 'plan.startKg': 90, 'plan.startDate': '2026-11-01', 'plan.targetKg': 80, 'plan.byDate': '2027-03-01', 'plan.focus': ['logging'], 'plan.rewards': [{ id: 'r', atKg: 2, text: 'shoes' }],
    'goals.targetWeightKg': 80, 'goals.weeklyPaceKg': 0.8, 'goals.proteinTarget': 150, 'goals.calorieMode': 'manual', 'goals.calorieTarget': 2000, 'goals.bodyType': 'athletic', 'goals.bodyPlanStartedOn': '2026-11-02', 'goals.stepsTarget': 9000, 'goals.calorieFloor': 1500,
    measuredTdee: { asOf: '2026-12-01', ratio: 1.1 }, autoActivity: { asOf: '2026-12-01', level: 'moderate' }, journey: { xpFloor: 900, earnedAt: { 'log-7': '2026-11-20' } },
    targetHistory: [{ date: '2026-11-05', key: 'x', label: 'x', from: 1, to: 2 }],
    weightScales: [{ id: 'main', name: 'Home', mode: 'auto', offsetKg: 0, learnedKg: 0.4, samples: 6 }], referenceScaleId: 'main',
  } });
  await M.CoachState.updateOne({ userId: uid }, { $set: { tone: 'strict', gentle: true, seenFeatures: ['x'], weekly: { decision: { action: 'HOLD' } }, daily: { x: 1 }, exp: { id: 'e' }, expHistory: [{ id: 'old' }], learn: { a: 1 }, changelog: [{ a: 1 }], autoUndo: { a: 1 }, gymToday: { date: '2026-12-01', kind: 'train' }, roughDates: ['2026-11-01'], event: { kind: 'trip', from: '2026-12-01', to: '2026-12-20', label: 'Goa' }, dietBreak: { kind: 'x', from: '2026-12-01', to: '2026-12-08' }, 'treat.entries': [{ date: '2026-11-01', name: 'cake', kcal: 300 }] } }, { upsert: true });
  await M.Goal.create({ userId: uid, title: 'Run 5k', target: 5, startDate: '2026-11-01' });
  await M.WorkoutPlanItem.create([{ userId: uid, date: '2026-12-05', title: 'Past', status: 'planned' }, { userId: uid, date: '2026-12-20', title: 'Future', status: 'planned' }]);
  await M.MealPlan.create([{ userId: uid, date: '2026-12-20', mealType: 'lunch', foodId: new mongoose.Types.ObjectId(), foodName: 'x', quantity: 1, servingUnit: 'serving', calories: 1, logged: false }, { userId: uid, date: '2026-12-20', mealType: 'dinner', foodId: new mongoose.Types.ObjectId(), foodName: 'y', quantity: 1, servingUnit: 'serving', calories: 1, logged: true }]);
  await M.TrainingProgram.create({ userId: uid, programId: 'p', startDate: '2026-11-01' });
}

test('refused without confirm:true (400) and without a valid day; nothing changes', { skip }, async () => {
  assert.equal((await call(tokens.a, 'POST', '/api/account/fresh-start', { today: RESET })).status, 400);
  assert.equal((await call(tokens.a, 'POST', '/api/account/fresh-start', { today: RESET, confirm: false })).status, 400);
  assert.equal((await call(tokens.a, 'POST', '/api/account/fresh-start', { confirm: true })).status, 400);
  assert.equal((await call(null, 'POST', '/api/account/fresh-start', { today: RESET, confirm: true })).status, 401);
  assert.equal(((await M.Profile.findOne({ userId: users.a })).analysisFrom || ''), '');
});

test('resets derived state, keeps logs and kept profile fields, archives goals, drops only future planned items; twice = same; other users untouched', { skip }, async () => {
  await addLogs(users.a, dates('2026-11-01', '2026-12-09'));   // old logs
  await seedDerived(users.a); await seedDerived(users.c);
  const cBefore = strip({ p: await M.Profile.findOne({ userId: users.c }).lean(), c: await M.CoachState.findOne({ userId: users.c }).lean(), g: await M.Goal.find({ userId: users.c }).lean(), w: await M.WorkoutPlanItem.find({ userId: users.c }).lean(), m: await M.MealPlan.find({ userId: users.c }).lean(), t: await M.TrainingProgram.find({ userId: users.c }).lean() });
  const logsBefore = await counts(users.a);
  const v0 = (await call(tokens.a, 'GET', '/api/sync/version')).v;

  const r1 = await call(tokens.a, 'POST', '/api/account/fresh-start', { today: RESET, confirm: true });
  assert.equal(r1.status, 200); assert.equal(r1.analysisFrom, RESET); assert.match(r1.message, /Starting fresh from 2026-12-10/);
  assert.equal(r1.reset.goalsArchived, 1); assert.equal(r1.reset.plannedWorkoutsRemoved, 1); assert.equal(r1.reset.plannedMealsRemoved, 1); assert.equal(r1.reset.trainingProgramRemoved, 1);
  assert.deepEqual(r1.kept.logs.WeightLog, logsBefore.WeightLog);

  // logs: every count identical
  assert.deepEqual(await counts(users.a), logsBefore);

  const p = await M.Profile.findOne({ userId: users.a }).lean();
  assert.equal(p.analysisFrom, RESET);
  assert.equal(p.plan.active, false); assert.equal(p.plan.targetKg, undefined); assert.equal(p.goals.targetWeightKg, null); assert.equal(p.plan.startKg, null); assert.equal(p.plan.startDate, ''); assert.equal(p.plan.byDate, '');
  assert.deepEqual(p.plan.focus, []); assert.deepEqual(p.plan.rewards, []); assert.deepEqual(p.plan.events, []); assert.equal(p.plan.breakUntil, '');
  assert.equal(p.goals.targetWeightKg, null); assert.equal(p.goals.weeklyPaceKg, 0.5); assert.equal(p.goals.proteinTarget, null); assert.equal(p.goals.calorieMode, 'auto'); assert.equal(p.goals.bodyPlanStartedOn, ''); assert.equal(p.goals.bodyType, '');
  assert.equal(p.measuredTdee, null); assert.equal(p.autoActivity, null); assert.deepEqual(p.journey, { xpFloor: 0, earnedAt: {} }); assert.deepEqual(p.targetHistory, []);
  assert.equal(p.weightScales[0].learnedKg, null); assert.equal(p.weightScales[0].samples, 0); assert.equal(p.weightScales[0].name, 'Home');
  // kept
  assert.equal(p.age, 30); assert.equal(p.sex, 'male'); assert.equal(p.heightCm, 178); assert.equal(p.activityLevel, 'light'); assert.equal(p.goals.stepsTarget, 9000); assert.equal(p.goals.calorieFloor, 1500); assert.equal(p.onboarded, true); assert.equal(p.referenceScaleId, 'main');

  const cs = await M.CoachState.findOne({ userId: users.a }).lean();
  assert.equal(cs.weekly, null); assert.equal(cs.daily, null); assert.equal(cs.exp, null); assert.deepEqual(cs.expHistory, []); assert.deepEqual(cs.learn, {}); assert.deepEqual(cs.changelog, []); assert.equal(cs.autoUndo, null); assert.equal(cs.gymToday, null);
  assert.deepEqual(cs.roughDates, []); assert.equal(cs.event.kind, ''); assert.equal(cs.dietBreak.to, ''); assert.deepEqual(cs.treat.entries, []);
  assert.equal(cs.tone, 'strict'); assert.equal(cs.gentle, true); assert.deepEqual(cs.seenFeatures, ['x']);

  // goals archived, not deleted; hidden from the list, still exported
  assert.equal(await M.Goal.countDocuments({ userId: users.a }), 1);
  assert.equal((await M.Goal.findOne({ userId: users.a })).archivedAt instanceof Date, true);
  assert.equal((await call(tokens.a, 'GET', '/api/goals')).goals.length, 0);
  const exp = await call(tokens.a, 'GET', '/api/account/export?format=json');
  assert.equal(exp.goals.length, 1); assert.equal(exp.foodLogs.length, logsBefore.FoodLog); assert.equal(exp.weightLogs.length, logsBefore.WeightLog);

  // future planned items only
  const items = await M.WorkoutPlanItem.find({ userId: users.a }).lean(); assert.deepEqual(items.map((i) => i.title), ['Past']);
  const meals = await M.MealPlan.find({ userId: users.a }).lean(); assert.deepEqual(meals.map((m) => m.logged), [true]);
  assert.equal(await M.TrainingProgram.countDocuments({ userId: users.a }), 0);

  // the other device is told
  assert.notEqual((await call(tokens.a, 'GET', '/api/sync/version')).v, v0);

  // idempotent
  const snap = async () => strip({ p: await M.Profile.findOne({ userId: users.a }).lean(), c: await M.CoachState.findOne({ userId: users.a }).lean(), g: await M.Goal.find({ userId: users.a }).lean(), n: await counts(users.a) });
  const s1 = await snap();
  const r2 = await call(tokens.a, 'POST', '/api/account/fresh-start', { today: RESET, confirm: true });
  assert.equal(r2.status, 200);
  assert.deepEqual(await snap(), s1);
  // a phone with an earlier clock never moves the reset day back
  await call(tokens.a, 'POST', '/api/account/fresh-start', { today: '2026-12-01', confirm: true });
  assert.equal((await M.Profile.findOne({ userId: users.a })).analysisFrom, RESET);

  // another person is never touched
  assert.deepEqual(strip({ p: await M.Profile.findOne({ userId: users.c }).lean(), c: await M.CoachState.findOne({ userId: users.c }).lean(), g: await M.Goal.find({ userId: users.c }).lean(), w: await M.WorkoutPlanItem.find({ userId: users.c }).lean(), m: await M.MealPlan.find({ userId: users.c }).lean(), t: await M.TrainingProgram.find({ userId: users.c }).lean() }), cBefore);
});

test('with old logs present, every analysis equals the same person without them', { skip }, async () => {
  // b: reset on RESET with NO old logs; a: reset on RESET WITH old logs (seeded above). Both get the same new logs.
  await call(tokens.b, 'POST', '/api/account/fresh-start', { today: RESET, confirm: true });
  const fresh = dates(RESET, TODAY);
  await addLogs(users.a, fresh, { kg0: 85 }); await addLogs(users.b, fresh, { kg0: 85 });
  for (const k of ['a', 'b']) await M.Profile.updateOne({ userId: users[k] }, { $set: { age: 30, sex: 'male', heightCm: 178, currentWeightKg: 85, activityLevel: 'light', 'goals.stepsTarget': 9000, 'goals.calorieFloor': 1500 } });   // the settings a reset keeps must match too

  const { loadCore } = require('../lib/planData');
  const { loadDaily } = require('../lib/dailyCoachData');
  const { loadSimple } = require('../lib/simpleData');
  const { loadJourney } = require('../lib/journeyData');
  const { refreshMeasuredTdee } = require('../lib/measuredMaintenance');
  const { lifetimeTotals } = require('../lib/progress');
  const pick = (c) => ({ days: c.days, weights: c.weights, sleep: c.sleep, strength: [...c.strengthDates].sort(), target: c.target });

  const a = await loadCore(users.a, TODAY, { historyDays: 400 }), b = await loadCore(users.b, TODAY, { historyDays: 400 });
  assert.deepEqual(pick(a), pick(b));
  assert.equal(a.days[0].date, RESET, 'the window starts on the reset day');
  assert.ok(a.weights.every((w) => w.date >= RESET));

  const da = await loadDaily(users.a, TODAY), db = await loadDaily(users.b, TODAY);
  assert.deepEqual({ days: da.days, w: da.weights, s: [...da.strengthDates] }, { days: db.days, w: db.weights, s: [...db.strengthDates] });

  const ma = (await refreshMeasuredTdee(users.a, TODAY, { force: true })).measuredTdee, mb = (await refreshMeasuredTdee(users.b, TODAY, { force: true })).measuredTdee;
  assert.deepEqual(ma, mb);

  const strip2 = (o) => { const x = JSON.parse(JSON.stringify(o)); delete x.goal?.id; return x; };
  const sa = await loadSimple(users.a, TODAY), sb = await loadSimple(users.b, TODAY);
  assert.deepEqual(strip2({ level: sa.level, streak: sa.streak, badges: sa.badges, weeklyScore: sa.weeklyScore, goal: sa.goal }), strip2({ level: sb.level, streak: sb.streak, badges: sb.badges, weeklyScore: sb.weeklyScore, goal: sb.goal }));
  const ja = await loadJourney(users.a, TODAY), jb = await loadJourney(users.b, TODAY);
  assert.deepEqual({ level: ja.level, streak: ja.streak, today: ja.today }, { level: jb.level, streak: jb.streak, today: jb.today });
  assert.deepEqual(await lifetimeTotals(users.a, { analysisFrom: RESET }), await lifetimeTotals(users.b, { analysisFrom: RESET }));
  assert.equal(sa.level.xp ?? sa.level.totalXp ?? 0, sb.level.xp ?? sb.level.totalXp ?? 0);

  // body plan (week counting and phase from the reset day)
  const ba = await call(tokens.a, 'GET', `/api/body-plan?date=${TODAY}&type=athletic&place=gym&level=beginner&days=3&minutes=60`);
  const bb = await call(tokens.b, 'GET', `/api/body-plan?date=${TODAY}&type=athletic&place=gym&level=beginner&days=3&minutes=60`);
  assert.equal(ba.status, 200); assert.deepEqual(ba.plan.adapt, bb.plan.adapt);

  // weekly coach decision inputs
  const wa = await call(tokens.a, 'GET', `/api/coach/weekly?today=${TODAY}`), wb = await call(tokens.b, 'GET', `/api/coach/weekly?today=${TODAY}`);
  if (wa.status === 200 && wb.status === 200) assert.deepEqual(wa.decision?.metrics, wb.decision?.metrics);
});

test('a log backfilled to a date before the reset day shows in History and Export but changes no analysis', { skip }, async () => {
  const { loadCore } = require('../lib/planData');
  const { loadSimple } = require('../lib/simpleData');
  const before = { core: await loadCore(users.a, TODAY, { historyDays: 400 }), simple: await loadSimple(users.a, TODAY) };
  const foodId = new mongoose.Types.ObjectId();
  await M.FoodLog.create({ userId: users.a, foodId, date: '2026-11-15', mealType: 'dinner', foodName: 'Backfilled', baseServingSize: 1, servingUnit: 'serving', consumedQuantity: 1, servings: 1, nutritionPerServing: { calories: 999 }, nutritionTotal: { calories: 999 } });
  await M.WeightLog.create({ userId: users.a, date: '2026-11-15', weightKg: 120 });
  const hist = await call(tokens.a, 'GET', `/api/progress/history?from=2026-11-01&to=${TODAY}`);
  assert.equal(hist.days.find((d) => d.date === '2026-11-15').calories >= 999, true, 'History still shows it');
  const w = await call(tokens.a, 'GET', '/api/weight');
  assert.ok(JSON.stringify(w).includes('120'), 'the weight list still shows it');
  const exp = await call(tokens.a, 'GET', '/api/account/export?format=json');
  assert.ok(exp.foodLogs.some((l) => l.foodName === 'Backfilled'));
  const after = { core: await loadCore(users.a, TODAY, { historyDays: 400 }), simple: await loadSimple(users.a, TODAY) };
  assert.deepEqual(after.core.days, before.core.days); assert.deepEqual(after.core.weights, before.core.weights);
  assert.deepEqual(JSON.parse(JSON.stringify(after.simple.level)), JSON.parse(JSON.stringify(before.simple.level)));
  assert.deepEqual(JSON.parse(JSON.stringify(after.simple.badges)), JSON.parse(JSON.stringify(before.simple.badges)));
});

test('after a reset the screens answer calmly (no errors, no NaN) for a person with no data since', { skip }, async () => {
  await call(tokens.c, 'POST', '/api/account/fresh-start', { today: TODAY, confirm: true });
  const paths = ['/api/profile', '/api/goals/simple', '/api/goals/journey', '/api/progress/achievements', '/api/progress/streaks', '/api/progress/weekly', '/api/plan/trend', '/api/plan/score', '/api/plan/outcomes', '/api/plan/patterns', '/api/plan/over-days', '/api/coach/weekly', '/api/coach/body', '/api/coach/hub', '/api/coach/weight-jump', '/api/coach/goal-range', '/api/body-plan', '/api/wrapped?health=1', '/api/lifts/summary'];
  for (const p of paths) {
    const r = await call(tokens.c, 'GET', `${p}${p.includes('?') ? '&' : '?'}today=${TODAY}&date=${TODAY}`);
    assert.ok(r.status < 500, `${p} -> ${r.status} ${r.message || ''}`);
    assert.ok(!/NaN|undefined/.test(JSON.stringify(r)), `${p} has NaN/undefined`);
  }
});
