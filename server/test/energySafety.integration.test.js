// The health answer reaches the profile, so every route sizes the target the same way.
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
  token = (await call('POST', '/api/auth/signup', { name: 'S', email: 'safety@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { age: 30, sex: 'female', heightCm: 170, currentWeightKg: 70, goals: { targetWeightKg: 60, calorieMode: 'manual', calorieTarget: 1200 } });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('the health answer lands on the profile and raises the main target; forgetting it undoes that', { skip }, async () => {
  assert.equal((await call('GET', '/api/profile')).profile.targets.calories, 1200);
  await call('POST', '/api/food-prefs/answer', { id: 'health', value: ['pregnant'] });
  const p = (await call('GET', '/api/profile')).profile;
  assert.deepEqual(p.healthFlags, ['pregnant']);
  assert.equal(p.targets.energy.reason, 'pregnant');
  assert.ok(p.targets.calories >= p.targets.energy.tdee);
  const plan = await call('PUT', '/api/plan', { targetKg: 60 });
  assert.equal(plan.status, 400);
  await call('DELETE', '/api/food-prefs');
  assert.equal((await call('GET', '/api/profile')).profile.targets.calories, 1200);
});

test('an answer given before the flags lived on the profile is copied over', { skip }, async () => {
  const Profile = require('../models/Profile'); const FoodPreference = require('../models/FoodPreference');
  const { backfillHealthFlags } = require('../lib/healthFlags');
  const me = await Profile.findOne();
  await FoodPreference.create({ userId: me.userId, health: { flags: ['breastfeeding'] } });
  await Profile.updateOne({ _id: me._id }, { $unset: { healthFlags: 1 } });
  assert.equal(await backfillHealthFlags(), 1);
  assert.equal((await call('GET', '/api/profile')).profile.targets.energy.reason, 'breastfeeding');
});
