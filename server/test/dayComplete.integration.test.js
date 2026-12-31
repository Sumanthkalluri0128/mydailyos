// The "Day complete" tick over HTTP, what history then says, and the date a new diet started. Needs MongoDB (test/helpers/mongo.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token, today, addDays;
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const me = () => require('../models/Profile').findOne().lean();

test.before(async () => {
  if (skip) return;
  ({ addDays } = require('../lib/dates')); today = require('../lib/dates').todayUtc();
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await call('POST', '/api/auth/signup', { name: 'D', email: 'daycomplete@test.dev', password: 'password123' })).token;
  await call('PATCH', '/api/profile', { age: 30, sex: 'male', heightCm: 175, currentWeightKg: 80, today, goals: { targetWeightKg: 72 } });
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('the tick is saved per day, replaying it changes nothing, and it can be taken back', { skip }, async () => {
  const path = `/api/food-logs/day-complete?date=${today}&today=${today}`;
  assert.equal((await call('GET', path)).complete, null);
  for (let i = 0; i < 2; i += 1) assert.equal((await call('PUT', '/api/food-logs/day-complete', { date: today, complete: true })).status, 200);
  const on = await call('GET', path);
  assert.equal(on.complete, true);
  assert.equal(on.needed, 10);                    // today counts from tomorrow
  assert.ok(on.countsFrom > today);               // a new diet
  assert.equal(await require('../models/DayMark').countDocuments(), 1);
  assert.equal((await me()).dayTickSince, today);
  await call('PUT', '/api/food-logs/day-complete', { date: today, complete: false });
  assert.equal((await call('GET', path)).complete, false);
  assert.equal((await call('PUT', '/api/food-logs/day-complete', { date: today })).status, 400);
  assert.equal((await call('PUT', '/api/food-logs/day-complete', { date: addDays(today, 30), complete: true })).status, 400);
});

test('history carries the tick and the number of meals', { skip }, async () => {
  const { userId } = await me();
  const food = (await require('../models/Food').create({ userId, name: 'Rice bowl', servingSize: 1, servingUnit: 'serving', calories: 500 }))._id;
  for (const mealType of ['lunch', 'lunch', 'dinner']) await call('POST', '/api/food-logs', { date: today, mealType, foodId: String(food), quantity: 1 });
  const [row] = (await require('../lib/progress').buildHistory(userId, today, today)).days;
  assert.equal(row.mealTypes, 2);
  assert.equal(row.complete, false);
});

test('a new diet is dated when the goal turns into weight loss, not when the number is only adjusted', { skip }, async () => {
  assert.equal((await me()).dietStartedOn, today);
  await require('../models/Profile').updateOne({}, { $set: { dietStartedOn: '2026-01-01' } });
  await call('PATCH', '/api/profile', { today, goals: { targetWeightKg: 70 } });
  assert.equal((await me()).dietStartedOn, '2026-01-01');
  await call('PATCH', '/api/profile', { today, goals: { targetWeightKg: 80 } });
  assert.equal((await me()).dietStartedOn, '');
  await call('PATCH', '/api/profile', { today, goals: { targetWeightKg: 72 } });
  assert.equal((await me()).dietStartedOn, today);
});

test('while a new diet settles, the reading from before it is kept', { skip }, async () => {
  const Profile = require('../models/Profile');
  await Profile.updateOne({}, { $set: { measuredTdee: { ratio: 1.05, kcal: 2500, confidence: 'high', asOf: addDays(today, -1) } } });
  const { userId } = await me();
  await require('../lib/measuredMaintenance').refreshMeasuredTdee(userId, today);
  assert.equal((await me()).measuredTdee.ratio, 1.05);
  await Profile.updateOne({}, { $set: { dietStartedOn: addDays(today, -60), 'measuredTdee.asOf': addDays(today, -1) } });
  await require('../lib/measuredMaintenance').refreshMeasuredTdee(userId, today);
  assert.equal((await me()).measuredTdee.ratio, null);
});

test('the ticks are in the data export and are deleted with the account', { skip }, async () => {
  const DayMark = require('../models/DayMark');
  const res = await fetch(`${base}/api/account/export?format=json`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await res.json()).dayMarks.length, 1);
  assert.equal((await call('DELETE', '/api/account/me', { password: 'password123' })).status, 200);
  assert.equal(await DayMark.countDocuments(), 0);
});
