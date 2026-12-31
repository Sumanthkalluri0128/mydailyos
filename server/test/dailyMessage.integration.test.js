// GET /api/coach/today: chosen once, the same for every client, marked done and never replaced. Real MongoDB.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token;
const T = new Date().toISOString().slice(0, 10);
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const get = () => call('GET', `/api/coach/today?today=${T}`);
const signup = async (email) => (await call('POST', '/api/auth/signup', { name: 'D', email, password: 'password123' })).token;
test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('flag off: nothing is stored and new people get no companion default', { skip }, async () => {
  token = await signup('off@test.dev');
  assert.equal((await get()).enabled, false);
  assert.equal((await call('GET', '/api/profile')).profile.companionsStartOff, undefined);
});

test('flag on: one choice a day, shared, then done with no replacement', { skip }, async () => {
  await require('../models/FeatureFlag').create({ key: 'daily-message', enabled: true, percent: 100 });
  token = await signup('on@test.dev');
  assert.equal((await call('GET', '/api/profile')).profile.companionsStartOff, true);
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a.message.kind, 'log');
  assert.deepEqual(a.message, b.message);
  await require('../models/FoodLog').collection.insertOne({ userId: (await require('../models/User').findOne({ email: 'on@test.dev' }))._id, date: T });
  const c = await get();
  assert.deepEqual([c.message.kind, c.message.done, c.message.how], ['log', true, 'logged']);
  await require('../models/FoodLog').deleteMany({});
  assert.equal((await get()).message.done, true, 'stays done');
});

test('a change already made today comes first, can be undone, and stays as done', { skip }, async () => {
  token = await signup('made@test.dev');
  await call('PATCH', '/api/profile', { currentWeightKg: 90, heightCm: 175, age: 30, sex: 'male', activityLevel: 'moderate' });
  const uid = (await require('../models/User').findOne({ email: 'made@test.dev' }))._id;
  const CoachState = require('../models/CoachState');
  await CoachState.updateOne({ userId: uid }, { $set: { autoUndo: { date: T, action: 'LADDER_STEPS', change: 'Step goal raised', auto: true, goals: {}, weekly: {} }, changelog: [{ date: T, action: 'LADDER_STEPS' }] } }, { upsert: true });
  const a = await get();
  assert.deepEqual([a.message.kind, a.message.mode, a.message.canUndo], ['plan', 'made', true]);
  assert.equal((await call('POST', '/api/coach/weekly/undo', { today: T })).status, 200);
  const b = await get();
  assert.deepEqual([b.message.kind, b.message.done, b.message.how, b.message.canUndo], ['plan', true, 'undone', false]);
});
