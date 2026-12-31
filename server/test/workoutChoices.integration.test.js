// The two workout choices (flag "workout-choices"): saving one own plan at a time, Classic staying put, and no new training arcs.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token;
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
const day = (n = 0) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const TODAY = day();

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await call('POST', '/api/auth/signup', { name: 'C', email: 'choices@test.dev', password: 'password123' })).token;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

const plan = (id, name = 'Mine', exId = 'machine-chest-press') => ({ id, name, createdAt: 5, days: [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, title: 'Push', warm: [{ id: 'w', name: 'Arm circles', dose: '1 min' }], cool: [], items: [{ id: exId, name: 'Machine Chest Press', cat: 'chest', unit: 'reps', sets: 3, reps: '8-12' }] })) });
const read = () => call('GET', '/api/custom-plans');

test('saving one plan leaves the others alone and converts nothing', { skip }, async () => {
  await call('PUT', '/api/custom-plans', { plans: [plan('web1', 'Web')] });
  const before = (await read()).plans[0];
  const made = await call('PUT', '/api/custom-plans/phone1', { plan: plan('phone1', 'Phone'), base: null });
  assert.equal(made.status, 200);
  assert.deepEqual(made.plans.map((p) => p.id), ['web1', 'phone1']);
  assert.deepEqual(made.plans[0], before);                                   // same ids, warm-ups and all
  assert.equal(made.source, 'auto');                                         // building a plan does not switch to it
  assert.equal((await call('PUT', '/api/custom-plans/phone1', { plan: plan('phone1', 'Phone'), base: null })).status, 200);   // sent twice
  assert.equal((await read()).plans.length, 2);
});

test('a stale save is refused; a fresh one goes through', { skip }, async () => {
  const seen = (await read()).plans.find((p) => p.id === 'web1');
  assert.equal((await call('PUT', '/api/custom-plans/web1', { plan: { ...seen, name: 'Renamed' }, base: seen })).status, 200);
  const stale = await call('PUT', '/api/custom-plans/web1', { plan: { ...seen, name: 'Old screen' }, base: seen });
  assert.equal(stale.status, 409);
  assert.equal((await read()).plans.find((p) => p.id === 'web1').name, 'Renamed');
  assert.equal((await call('PUT', '/api/custom-plans/web1', { plan: plan('other'), base: seen })).status, 400);
});

test('deleting one plan: the planner returns to automatic, hand-added days stay, and it cannot be saved back', { skip }, async () => {
  const own = (await call('POST', '/api/workout-plan', { date: day(1), title: 'Swim', activityName: 'Swimming', minutes: 30 }));
  assert.ok(own.status < 300, JSON.stringify(own));
  await call('PUT', '/api/custom-plans', { source: 'custom:phone1', today: TODAY });
  const range = `/api/workout-plan?from=${TODAY}&to=${day(10)}&today=${TODAY}`;
  assert.ok((await call('GET', range)).items.some((i) => i.planSource === 'custom:phone1'));
  const seen = (await read()).plans.find((p) => p.id === 'phone1');
  const gone = await call('DELETE', '/api/custom-plans/phone1');
  assert.equal(gone.source, 'auto');
  assert.deepEqual(gone.plans.map((p) => p.id), ['web1']);
  const items = (await call('GET', range)).items;
  assert.ok(!items.some((i) => i.planSource === 'custom:phone1'));
  assert.ok(items.some((i) => i.title === 'Swim'));
  assert.equal((await call('PUT', '/api/custom-plans/phone1', { plan: seen, base: seen })).status, 409);
  assert.equal((await call('DELETE', '/api/custom-plans/phone1')).status, 200);
});

test('Classic chosen on purpose stays until the person switches', { skip }, async () => {
  await call('PUT', '/api/custom-plans', { source: 'classic', today: TODAY });
  await call('PUT', '/api/custom-plans/phone2', { plan: plan('phone2'), base: null, today: TODAY });
  await call('GET', `/api/workout-plan?from=${TODAY}&to=${day(10)}&today=${TODAY}`);
  assert.equal((await read()).source, 'classic');
});

test('training arcs: with the flag on no new start, an arc in progress can still be finished', { skip }, async () => {
  const list = await call('GET', '/api/training/programs');
  const programId = list.programs[0].id;
  assert.ok((await call('POST', '/api/training/programs/start', { programId, date: TODAY })).status < 300);   // flag off: as before
  await require('../models/FeatureFlag').create({ key: 'workout-choices', enabled: true, percent: 100 });
  const again = await call('POST', '/api/training/programs/start', { programId, date: TODAY });
  assert.equal(again.status, 409);
  assert.match(again.message, /closed to new starts/);
  const active = (await call('GET', `/api/training/programs/active?date=${TODAY}`)).active;
  assert.ok(active, 'still there');
  const done = await call('POST', '/api/training/programs/done', { date: TODAY, week: 1, day: 1 });
  assert.ok(done.status < 300, JSON.stringify(done));
});
