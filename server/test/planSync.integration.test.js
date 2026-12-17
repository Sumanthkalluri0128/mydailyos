// The planner follows the active plan (lib/planSync): switching, keeping the person's own items, and deleting the plan in use.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const P = require('../lib/workoutPlanner');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, alice, bob;
async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
const plus = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const TODAY = plus(0);
const addD = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const get = (token, from, to) => call(token, 'GET', `/api/workout-plan?from=${from}&to=${to}`);

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = (await call(null, 'POST', '/api/auth/signup', { name: 'A', email: 'a-sync@test.dev', password: 'password123' })).token;
  bob = (await call(null, 'POST', '/api/auth/signup', { name: 'B', email: 'b-sync@test.dev', password: 'password123' })).token;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

const DAY = (dow, name) => ({ dow, title: `Mine ${dow}`, items: [{ id: 'leg-press', name, cat: 'Legs', unit: 'reps', sets: 3, reps: '8-10' }] });
const MINE = { id: 'p1', name: 'My split', days: [1, 2, 3, 4, 5, 6, 7].map((d) => DAY(d, 'Leg Press')) };
const put = (body) => call(alice, 'PUT', '/api/custom-plans', { today: TODAY, ...body });
const sync = async () => (await call(alice, 'GET', `/api/workout-plan?from=${TODAY}&to=${plus(20)}&today=${TODAY}`)).items;
const made = (items) => items.filter((i) => i.planSource);
const onePerDay = (items) => assert.equal(new Set(items.map((i) => i.date)).size, items.length, 'one generated item per day');

test('custom to Classic and back: no duplicates, manual, done and skipped items stay', { skip }, async () => {
  await put({ plans: [MINE], source: 'custom:p1' });
  let items = await sync();
  assert.equal(made(items).length, 14); onePerDay(made(items));
  assert.ok(made(items).every((i) => i.planSource === 'custom:p1' && i.minutes > 0));
  const hand = (await call(alice, 'POST', '/api/workout-plan', { date: plus(2), today: TODAY, kind: 'cardio', title: 'My run', minutes: 25 })).item;
  const skipped = made(items)[3], done = made(items)[4];
  await call(alice, 'PATCH', `/api/workout-plan/${skipped._id}`, { status: 'skipped', today: TODAY });
  await call(alice, 'PATCH', `/api/workout-plan/${done._id}`, { status: 'done', today: TODAY });

  await put({ source: 'classic' });
  items = await sync();
  assert.ok(items.some((i) => i._id === hand._id));
  assert.ok(items.some((i) => i._id === skipped._id) && items.some((i) => i._id === done._id));
  assert.ok(made(items).filter((i) => i.status === 'planned').every((i) => i.planSource === 'classic'));
  onePerDay(made(items));

  await put({ source: 'custom:p1' });
  items = await sync();
  assert.ok(made(items).every((i) => i.planSource === 'custom:p1')); onePerDay(made(items));
  assert.ok(items.some((i) => i._id === hand._id));
  const again = await Promise.all([sync(), sync(), sync()]);
  assert.deepEqual(again.map((l) => l.length), [items.length, items.length, items.length], 'asking again (even at once) adds nothing');
});

test('a changed or deleted generated item is the person\'s: kept as theirs, not made again', { skip }, async () => {
  let items = await sync();
  const [, a, b] = made(items).filter((i) => i.status === 'planned');
  const edited = await call(alice, 'PATCH', `/api/workout-plan/${a._id}`, { title: 'Changed by me', today: TODAY });
  assert.equal(edited.item.planSource, '');
  await call(alice, 'DELETE', `/api/workout-plan/${b._id}?today=${TODAY}`);
  items = await sync();
  assert.equal(made(items).filter((i) => i.date === a.date || i.date === b.date).length, 0);
  assert.ok(items.some((i) => i.title === 'Changed by me'));
});

test('deleting the active own plan: the server says automatic and the planner follows', { skip }, async () => {
  const r = await put({ plans: [] });
  assert.equal(r.source, 'auto');
  assert.deepEqual(r.removed, ['p1']);
  assert.ok(made(await sync()).filter((i) => i.status === 'planned').every((i) => i.planSource === 'classic' || i.planSource === 'smart'));
  assert.equal((await put({ source: 'custom:p1' })).source, 'auto', 'a late write of the deleted plan is refused');
});

test('automatic with a ready Smart program: the planner is made from it', { skip }, async () => {
  const Profile = require('../models/Profile');
  const user = (await require('../models/User').findOne({ email: 'a-sync@test.dev' }).lean())._id;
  await Profile.updateOne({ userId: user }, { $set: { age: 30, sex: 'male', heightCm: 173, currentWeightKg: 78, 'goals.bodyType': 'lean' } }, { upsert: true });
  const plan = (await call(alice, 'GET', '/api/body-plan')).plan;
  assert.ok(plan.ready, plan.message);
  await put({ source: 'auto' });
  const open = made(await sync()).filter((i) => i.status === 'planned');
  assert.ok(open.length > 0 && open.every((i) => i.planSource === 'smart' && i.minutes > 0), JSON.stringify(open.slice(0, 2)));
  onePerDay(open);
});
