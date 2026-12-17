// The same goal weight and pace on every screen's API, from either side, and a migration that is safe to run twice. Real MongoDB.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token;
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await call('POST', '/api/auth/signup', { name: 'W', email: 'w-goal@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { currentWeightKg: 90, heightCm: 175, age: 30, sex: 'male', activityLevel: 'moderate' });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

async function everywhere() {
  const [plan, journey, goals, simple, profile, coach] = await Promise.all(['/api/plan', '/api/goals/journey', '/api/goals', '/api/goals/simple', '/api/profile', '/api/coach/weekly'].map((p) => call('GET', p)));
  return {
    northStar: [plan.plan.targetKg, plan.plan.paceKg],
    goalsScreen: [journey.weightJourney.targetKg, goals.goals.find((g) => g.metric === 'weight').target, journey.goalWeightKg],
    gymLog: [profile.profile.goals.targetWeightKg, profile.profile.goals.weeklyPaceKg],   // the Gym log reads these two
    home: simple.goal.targetKg,
    progress: profile.profile.progress.targetKg,
    coach: 90 - coach.decision.forecast.remainingKg,   // the forecast reports the distance from 90 kg
  };
}
const same = (kg, pace) => ({ northStar: [kg, pace], goalsScreen: [kg, kg, kg], gymLog: [kg, pace], home: kg, progress: kg, coach: kg });

test('set in North Star, then change in Profile: every screen follows both times', { skip }, async () => {
  assert.equal((await call('PUT', '/api/plan', { targetKg: 80 })).status, 200);
  const pace = (await call('GET', '/api/profile')).profile.goals.weeklyPaceKg;
  assert.equal((await call('POST', '/api/goals', { title: 'Cut', metric: 'weight', unit: 'kg' })).status, 201);
  assert.deepEqual(await everywhere(), same(80, pace));
  await call('PATCH', '/api/profile', { goals: { targetWeightKg: 76, weeklyPaceKg: 0.25 } });
  assert.deepEqual(await everywhere(), same(76, 0.25));
});

test('a target typed on the Goals page is the profile target', { skip }, async () => {
  const g = (await call('GET', '/api/goals')).goals[0];
  assert.equal((await call('PATCH', `/api/goals/${g._id}`, { target: 78 })).status, 200);
  assert.equal((await call('GET', '/api/profile')).profile.goals.targetWeightKg, 78);
  const stored = await require('../models/Goal').findById(g._id).lean();
  assert.equal(stored.target, undefined, 'no second copy');
});

test('migration removes the old copies and is safe to run twice', { skip }, async () => {
  const Profile = require('../models/Profile'), CoachState = require('../models/CoachState');
  await Profile.collection.updateMany({}, { $set: { 'plan.targetKg': 82, 'plan.paceKg': 1 } });
  const { migrateWeightGoals } = require('../lib/weightGoal');
  assert.equal(await migrateWeightGoals({ Profile, CoachState }), 1);
  const first = await Profile.collection.findOne({});
  assert.equal(await migrateWeightGoals({ Profile, CoachState }), 0);
  assert.deepEqual(await Profile.collection.findOne({}), first);
  assert.deepEqual([first.goals.targetWeightKg, 'targetKg' in first.plan, 'paceKg' in first.plan], [78, false, false]);
});

test('clearing the target turns the plan off; an underweight body plan leaves no target behind', { skip }, async () => {
  await call('PATCH', '/api/profile', { goals: { targetWeightKg: null } });
  assert.deepEqual([(await call('GET', '/api/plan')).plan.active, (await call('GET', '/api/plan')).plan.targetKg], [false, null]);
  await call('PUT', '/api/plan', { targetKg: 80 });
  await require('../models/Profile').updateMany({}, { $set: { currentWeightKg: 50 } });
  await require('../models/WeightLog').updateMany({}, { $set: { weightKg: 50 } });
  assert.equal((await call('POST', '/api/body-plan/apply', { type: 'lean' })).status, 200);
  const p = (await call('GET', '/api/plan')).plan;
  assert.deepEqual([p.active, p.targetKg], [false, null]);
});
