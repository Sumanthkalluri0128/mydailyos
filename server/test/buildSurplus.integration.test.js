// Saving Build mode against a real MongoDB: what is stored is what Home reads, and choosing something else ends it.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose;
async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

async function person(who, weightKg) {
  const r = await call(null, 'POST', '/api/auth/signup', { name: who, email: `${who}-build@test.dev`, password: 'password123' });
  assert.ok(r.token, 'sign up');
  const p = await call(r.token, 'PATCH', '/api/profile', { age: 30, sex: 'male', heightCm: 175, currentWeightKg: weightKg, activityLevel: 'light', activityMode: 'manual' });
  assert.equal(p.status, 200);
  return r.token;
}
const profile = async (t) => (await call(t, 'GET', '/api/profile')).profile;

for (const [who, kg] of [['under', 52], ['normal', 58]]) {
  test(`saving Build (${kg} kg) stores the surplus; a goal weight or clearing the body goal ends it`, { skip }, async () => {
    const t = await person(who, kg);
    if (who === 'normal') { // lean by tape: Build mode without being underweight
      const userId = require('jsonwebtoken').decode(t).sub;
      const date = new Date().toISOString().slice(0, 10);
      await require('../models/HealthLog').insertMany([{ userId, date, type: 'waist', value: 70 }, { userId, date, type: 'neck', value: 40 }]);
    }
    const a = await call(t, 'POST', '/api/body-plan/apply', { type: 'muscular' });
    assert.equal(a.status, 200);
    assert.equal(a.plan.mode, 'build');
    let p = await profile(t);
    assert.equal(p.goals.buildMode, true);
    assert.equal(p.goals.calorieTarget, a.plan.calories, 'the stored target is the plan');
    assert.ok(a.plan.calories - (10 * kg + 6.25 * 175 - 150 + 5) * 1.375 >= 245);
    await call(t, 'PATCH', '/api/profile', { goals: { targetWeightKg: 70 } });
    assert.equal((await profile(t)).goals.buildMode, false);
    await call(t, 'POST', '/api/body-plan/apply', { type: 'muscular' });
    p = await profile(t);
    assert.equal(p.goals.targetWeightKg, 70, 'saving the plan again keeps the goal weight the person typed');
    assert.equal(p.goals.buildMode, false);
    await call(t, 'PATCH', '/api/profile', { goals: { targetWeightKg: null } });
    await call(t, 'POST', '/api/body-plan/apply', { type: 'muscular' });
    assert.equal((await profile(t)).goals.buildMode, true);
    await call(t, 'PATCH', '/api/profile', { goals: { bodyType: '' } });
    assert.equal((await profile(t)).goals.buildMode, false);
  });
}
