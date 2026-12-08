// POST /api/activities/gym-sync checks the shape and size of what it is sent (400 with a message) before doing any work. Real MongoDB.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, alice;
async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
const entry = (id, over = {}) => ({ id, date: '2026-11-05', name: 'Bench press', cat: 'Chest', unit: 'reps', sets: [{ kg: 40, reps: 8 }], minutes: 10, kcal: 50, ...over });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = (await call(null, 'POST', '/api/auth/signup', { name: 'A', email: 'a-gsv@test.dev', password: 'password123', ageConfirmed: true })).token;
  const Activity = require('../models/Activity');
  await Activity.create({ name: 'Strength Training', category: 'Strength', met: 5 });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('gym-sync: needs a signed-in person', { skip }, async () => {
  assert.equal((await call(null, 'POST', '/api/activities/gym-sync', { entries: [entry('g1')] })).status, 401);
});

test('gym-sync: a wrong shape is a 400 with a message, and nothing is written', { skip }, async () => {
  const ActivityLog = require('../models/ActivityLog');
  for (const bad of [{ entries: 'nope' }, { entries: { a: 1 } }, { entries: [null] }, { entries: ['x'] }, { removeIds: 'g1' }, { removeIds: [{}] }, { removeIds: ['x'.repeat(65)] },
    { entries: Array.from({ length: 101 }, (_, i) => entry(`g${i}`)) }, { removeIds: Array.from({ length: 301 }, (_, i) => `g${i}`) }]) {
    const r = await call(alice, 'POST', '/api/activities/gym-sync', bad);
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60)); assert.equal(r.success, false); assert.ok(r.message);
  }
  assert.equal(await ActivityLog.countDocuments({ source: 'gymlog' }), 0);
});

test('gym-sync: the limits the phone uses (100 entries, 300 removals) and an empty body are accepted', { skip }, async () => {
  const empty = await call(alice, 'POST', '/api/activities/gym-sync', {});
  assert.equal(empty.status, 200); assert.deepEqual(empty.synced, []); assert.equal(empty.removed, 0);
  const full = await call(alice, 'POST', '/api/activities/gym-sync', { entries: Array.from({ length: 100 }, (_, i) => entry(`g${i}`)), removeIds: Array.from({ length: 300 }, (_, i) => `old${i}`) });
  assert.equal(full.status, 200); assert.equal(full.synced.length, 100);
});

test('gym-sync: a good request still syncs, edits in place, and removes', { skip }, async () => {
  const a = await call(alice, 'POST', '/api/activities/gym-sync', { entries: [entry('keep'), entry('drop')] });
  assert.deepEqual(a.synced.sort(), ['drop', 'keep']);
  const b = await call(alice, 'POST', '/api/activities/gym-sync', { entries: [entry('keep', { kcal: 99 })], removeIds: ['drop'] });
  assert.equal(b.status, 200); assert.equal(b.removed, 1);
  const ActivityLog = require('../models/ActivityLog');
  assert.equal(await ActivityLog.countDocuments({ clientId: 'gym-drop' }), 0);
  assert.equal((await ActivityLog.findOne({ clientId: 'gym-keep' }).lean()).caloriesBurned, 99);
});
