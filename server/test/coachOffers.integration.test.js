// A suggestion saved before the near-goal fix may still be on someone's screen (and queued on a phone). Real routes, real MongoDB:
// tapping it changes nothing, and the next read works the week out again instead of showing the old button.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token, userId;
const today = new Date().toISOString().slice(0, 10);
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await call('POST', '/api/auth/signup', { name: 'Of', email: 'of@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { sex: 'male', age: 30, heightCm: 175, activityLevel: 'light', activityMode: 'manual', currentWeightKg: 71, goals: { targetWeightKg: 70 } });
  userId = (await require('../models/Profile').findOne().lean()).userId;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('an old, untrue suggestion is refused on tap and replaced on the next read', { skip }, async () => {
  const CoachState = require('../models/CoachState'); const Profile = require('../models/Profile');
  const target = async () => require('../lib/energy').expectedEnergy(await Profile.findOne({ userId }).lean()).calorieTarget;
  assert.equal(await target(), 1980);
  const old = { id: 'old-one', action: 'LADDER_CUT', headline: 'Step 3', messages: [], apply: { type: 'pace', weeklyPaceKg: 0.35, from: 0.5, calorieTarget: 1880 }, onApply: {}, metrics: {}, date: today, applied: false };
  await CoachState.findOneAndUpdate({ userId }, { $set: { weekly: { lastReview: today, sigCheckedOn: today, dirty: false, decision: old } } }, { upsert: true });

  const tap = await call('POST', '/api/coach/weekly/apply', { today, decisionId: 'old-one' });
  assert.equal(tap.status, 409, JSON.stringify(tap));
  assert.equal(await target(), 1980);
  assert.equal((await CoachState.findOne({ userId }).lean()).changelog.length, 0);

  const seen = await call('GET', `/api/coach/weekly?today=${today}`);
  assert.equal(seen.status, 200);
  assert.notEqual(seen.decision.id, 'old-one');
  assert.ok(!seen.decision.apply || seen.decision.apply.type === 'steps', JSON.stringify(seen.decision.apply));
  assert.equal(await target(), 1980);
});
