// v89 "stop meal plans from doubling", end to end against a real MongoDB (same harness as duplicateGuards.integration.test.js):
//   Plan my week -> Fix my day / Healthy day gives ONE set of meals for the date; hand-added meals are replaced too;
//   eaten and locked meals survive and keep their slot; a template applied twice adds nothing; replace:true keeps a locked meal alone.
// The no-database version of the same rules is dayClear.unit.test.js. This file needs TEST_MONGO_URI or mongodb-memory-server.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, token;
const plus = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const foodIds = {};

async function call(method, path, { body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
const rowsOn = async (date) => (await call('GET', `/api/meal-plans?from=${date}&to=${date}`)).items;
const inMeal = (rows, meal) => rows.filter((r) => r.mealType === meal);
const add = (date, mealType, key) => call('POST', '/api/meal-plans', { body: { date, mealType, foodId: foodIds[key], quantity: 1, today: plus(0) } });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start());
  await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const s = await call('POST', '/api/auth/signup', { body: { name: 'Doubling', email: 'doubling@test.dev', password: 'password123' } });
  token = s.token;
  const u = await call('PATCH', '/api/profile', { body: { age: 30, sex: 'female', heightCm: 165, currentWeightKg: 70, onboarded: true } });
  assert.equal(u.status, 200);
  // A small shared catalogue the gentle-day builder can make plates from (carb + protein + vegetable, names it recognises).
  const Food = require('../models/Food');
  const mk = (name, calories, protein, carbohydrates, fat, fiber) => Food.create({ name, servingSize: 1, servingUnit: 'serving', calories, protein, carbohydrates, fat, fiber });
  for (const [key, f] of Object.entries({
    roti: await mk('Roti', 100, 3, 18, 2, 3), idli: await mk('Idli', 60, 2, 12, 0.5, 1), dal: await mk('Moong dal', 150, 9, 20, 3, 5),
    paneer: await mk('Paneer bhurji', 230, 15, 5, 17, 1), sabzi: await mk('Mixed sabzi', 90, 2, 10, 4, 4),
  })) foodIds[key] = String(f._id);
  require('../lib/foodCache').clearFoodCache();
});
test.after(async () => {
  if (skip) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((r) => server.close(r));
  await dbHelper.stop();
});

test('Plan my week, then Fix my day: one set of meals for that date', { skip }, async () => {
  const date = plus(1);
  const plan = await call('POST', '/api/meal-plans/auto', { body: { from: date, days: 1, today: plus(0) } });
  assert.equal(plan.status, 201, plan.message);
  assert.ok((await rowsOn(date)).some((r) => r.auto), 'Plan my week made rows');
  const fix = await call('POST', '/api/plan/rescue-day', { body: { date, today: plus(0) } });
  assert.equal(fix.status, 201, fix.message);
  const rows = await rowsOn(date);
  assert.equal(rows.some((r) => r.auto), false, 'no Plan my week row is left beside the gentle day');
  for (const meal of new Set(fix.items.map((i) => i.mealType))) assert.ok(inMeal(rows, meal).every((r) => r.rescue), `${meal}: only the gentle-day rows`);
});

test('Plan my week, then Healthy day: one set of meals for that date', { skip }, async () => {
  const date = plus(2);
  assert.equal((await call('POST', '/api/meal-plans/auto', { body: { from: date, days: 1, today: plus(0) } })).status, 201);
  const hd = await call('POST', `/api/plan/diet-day/apply?today=${plus(0)}`, { body: { date, diet: 'v', variant: 0 } });
  assert.equal(hd.status, 201);
  const rows = await rowsOn(date);
  assert.equal(rows.length, hd.count);
  assert.ok(rows.every((r) => r.why === 'Healthy day'), 'nothing from Plan my week survives');
  const again = await call('POST', `/api/plan/diet-day/apply?today=${plus(0)}`, { body: { date, diet: 'v', variant: 0 } });
  assert.equal((await rowsOn(date)).length, again.count, 'applying Healthy day twice leaves one set');
});

test('hand-added meals, then Fix my day: they are replaced, not doubled', { skip }, async () => {
  const date = plus(3);
  const mine = [(await add(date, 'breakfast', 'idli')).item._id, (await add(date, 'dinner', 'roti')).item._id, (await add(date, 'dinner', 'dal')).item._id];
  const fix = await call('POST', '/api/plan/rescue-day', { body: { date, today: plus(0) } });
  assert.equal(fix.status, 201, fix.message);
  const rows = await rowsOn(date);
  for (const meal of new Set(fix.items.map((i) => i.mealType))) assert.ok(inMeal(rows, meal).every((r) => r.rescue), `${meal}: only the gentle-day rows`);
  for (const id of mine) { const r = rows.find((x) => x._id === id); if (r) assert.equal(fix.items.some((i) => i.mealType === r.mealType), false, 'a hand-added row only survives in a meal the gentle day left alone'); }
});

test('logged and locked rows survive Fix my day and Healthy day and keep their slot', { skip }, async () => {
  for (const kind of ['fix', 'healthy']) {
    const date = plus(kind === 'fix' ? 4 : 5);
    const eaten = (await add(date, 'breakfast', 'idli')).item;
    const kept = (await add(date, 'lunch', 'dal')).item;
    await add(date, 'dinner', 'roti');                                         // a plain pending row: this one is replaced
    assert.equal((await call('POST', `/api/meal-plans/${eaten._id}/log`, { body: { date } })).status, 201);
    assert.equal((await call('POST', '/api/meal-plans/lock', { body: { date, mealType: 'lunch', locked: true } })).status, 200);
    const out = kind === 'fix'
      ? await call('POST', '/api/plan/rescue-day', { body: { date, today: plus(0) } })
      : await call('POST', `/api/plan/diet-day/apply?today=${plus(0)}`, { body: { date, diet: 'v', variant: 0 } });
    assert.equal(out.status, 201, out.message);
    const rows = await rowsOn(date);
    assert.deepEqual(inMeal(rows, 'breakfast').map((r) => r._id), [eaten._id], `${kind}: the eaten meal is untouched, nothing added to it`);
    assert.equal(inMeal(rows, 'breakfast')[0].logged, true);
    assert.deepEqual(inMeal(rows, 'lunch').map((r) => r._id), [kept._id], `${kind}: the locked meal is untouched, nothing added beside it`);
    assert.equal(inMeal(rows, 'lunch')[0].locked, true);
    if (kind === 'healthy') assert.deepEqual(out.skippedMeals.sort(), ['breakfast', 'lunch']);
    else assert.ok(out.lockedMeals.includes('lunch'));
  }
});

test('a template applied twice adds nothing the second time; replace:true keeps a locked meal alone', { skip }, async () => {
  const src = plus(20), dst = plus(30);
  await add(src, 'breakfast', 'idli'); await add(src, 'lunch', 'dal'); await add(plus(21), 'dinner', 'roti');
  const saved = await call('POST', '/api/meal-plans/templates', { body: { name: 'No doubling', from: src } });
  assert.equal(saved.status, 201, saved.message);
  const id = saved.template.id;
  const first = await call('POST', `/api/meal-plans/templates/${id}/apply`, { body: { from: dst, today: plus(0) } });
  assert.equal(first.saved, 3);
  const second = await call('POST', `/api/meal-plans/templates/${id}/apply`, { body: { from: dst, today: plus(0) } });
  assert.equal(second.saved, 0, 'nothing added the second time');
  assert.equal((await rowsOn(dst)).length, 2);

  // replace:true with a locked lunch: the locked meal stays alone, the pending breakfast is replaced
  const before = await rowsOn(dst);
  const lockedLunch = inMeal(before, 'lunch')[0];
  assert.equal((await call('POST', '/api/meal-plans/lock', { body: { date: dst, mealType: 'lunch', locked: true } })).status, 200);
  const rep = await call('POST', `/api/meal-plans/templates/${id}/apply`, { body: { from: dst, today: plus(0), replace: true } });
  assert.equal(rep.status, 201);
  const after = await rowsOn(dst);
  assert.deepEqual(inMeal(after, 'lunch').map((r) => r._id), [lockedLunch._id], 'only the locked row is in that meal');
  assert.equal(inMeal(after, 'breakfast').length, 1, 'the pending breakfast was replaced, not doubled');
  const again = await call('POST', `/api/meal-plans/templates/${id}/apply`, { body: { from: dst, today: plus(0), replace: true } });
  assert.equal(again.status, 201);
  assert.equal((await rowsOn(dst)).length, after.length, 'replace:true twice gives the same week');
});
