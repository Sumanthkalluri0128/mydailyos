// The diet answer lives in Food Preferences; the calorie engine reads the profile. The routes copy it across.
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
  token = (await call('POST', '/api/auth/signup', { name: 'V', email: 'veg@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { age: 30, sex: 'male', heightCm: 178, currentWeightKg: 80, goals: { bodyType: 'muscular', targetWeightKg: 85 } });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

const profile = async () => (await call('GET', '/api/profile')).profile;

test('the diet answer lands on the profile and lowers automatic protein; forgetting it undoes that', { skip }, async () => {
  const before = (await profile()).targets.macros.protein;
  await call('POST', '/api/food-prefs/answer', { id: 'diet', value: 'veg' });
  const p = await profile();
  assert.equal(p.dietPref, 'veg');
  assert.ok(p.targets.macros.protein <= 128 && p.targets.macros.protein < before, `${before} -> ${p.targets.macros.protein}`);
  await call('DELETE', '/api/food-prefs');
  assert.equal((await profile()).targets.macros.protein, before);
});

test('an answer given before the diet lived on the profile is copied over', { skip }, async () => {
  const Profile = require('../models/Profile'); const FoodPreference = require('../models/FoodPreference');
  const { backfillDietPref } = require('../lib/dietPref');
  const me = await Profile.findOne();
  await FoodPreference.create({ userId: me.userId, diet: 'vegan' });
  await Profile.updateOne({ _id: me._id }, { $unset: { dietPref: 1 } });
  assert.equal(await backfillDietPref(), 1);
  assert.equal((await profile()).dietPref, 'vegan');
  await Profile.updateOne({ _id: me._id }, { $unset: { dietPref: 1 } });
  assert.equal((await profile()).dietPref, 'vegan', 'a restored profile without it is filled on read');
});
