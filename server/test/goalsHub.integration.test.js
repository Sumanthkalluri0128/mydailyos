// The Goals screen (flag "goals-hub"): saving the training setup must never touch a goal or a daily target, and a
// target the safety check refuses must stay refused. Real MongoDB.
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
  token = (await call('POST', '/api/auth/signup', { name: 'G', email: 'g-hub@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { currentWeightKg: 90, heightCm: 175, age: 30, sex: 'male', activityLevel: 'moderate' });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

const stored = async () => (await require('../models/Profile').findOne({}).lean());

test('training setup saves training only: goals and plan stay exactly as they were', { skip }, async () => {
  assert.equal((await call('POST', '/api/body-plan/apply', { type: 'lean' })).status, 200);
  await call('PATCH', '/api/profile', { goals: { calorieMode: 'manual', calorieTarget: 2100, proteinTarget: 140, waterTargetMl: 2500, stepsTarget: 7000, exerciseMinutesTarget: 45 } });
  const before = await stored();
  const r = await call('POST', '/api/body-plan/training', { training: { place: 'home', level: 'beginner', days: 3, minutes: 30 } });
  assert.equal(r.status, 200);
  const after = await stored();
  assert.deepEqual(after.goals, before.goals);
  assert.deepEqual(after.plan, before.plan);
  assert.deepEqual([after.training.place, after.training.days, after.training.minutes], ['home', 3, 30]);
  assert.equal(r.plan.training.prefs.place, 'home');
});

test('training setup needs a training object and a signed-in person', { skip }, async () => {
  assert.equal((await call('POST', '/api/body-plan/training', {})).status, 400);
  const mine = token; token = null;
  assert.equal((await call('POST', '/api/body-plan/training', { training: {} })).status, 401);
  token = mine;
});

test('the safety check the Goals screen runs first still refuses unsafe targets', { skip }, async () => {
  for (const [key, value] of [['calories', 600], ['protein', 900], ['goalWeight', 40]]) {
    const r = await call('POST', '/api/goals/check-target', { key, value });
    assert.equal(r.ok, false, `${key} ${value}`);
  }
});

test('a weight goal added with no target of its own leaves the goal weight alone', { skip }, async () => {
  await call('PUT', '/api/plan', { targetKg: 80 });
  assert.equal((await call('POST', '/api/goals', { title: 'Cut', metric: 'weight', unit: 'kg' })).status, 201);
  assert.equal((await stored()).goals.targetWeightKg, 80);
});
