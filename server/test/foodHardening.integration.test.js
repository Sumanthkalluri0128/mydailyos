// v88 food fixes (review "Server robustness"): a partial edit keeps what was not sent, favourites are atomic and bounded,
// and a feedback tap cannot read another person's custom food name.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, Food;
async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, ...json };
}
const signup = (email) => call('POST', '/api/auth/signup', { body: { name: 'T', email, password: 'password123', ageConfirmed: true } });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  Food = require('../models/Food');
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('editing a food with only some fields keeps the micronutrients and serving units that were not sent', { skip }, async () => {
  const a = await signup('food-a@test.dev');
  const made = await call('POST', '/api/foods', { token: a.token, body: { name: 'Dal', servingSize: 100, servingUnit: 'g', calories: 120, protein: 8, vitaminC: 12, units: [{ label: 'bowl', quantity: 200 }] } });
  assert.equal(made.status, 201);
  const id = made.food._id;
  const edit = await call('PUT', `/api/foods/${id}`, { token: a.token, body: { name: 'Dal tadka', servingSize: 100, calories: 130 } });   // an older app / quick edit: no micros, no units
  assert.equal(edit.status, 200, JSON.stringify(edit));
  const stored = await Food.findById(id).lean();
  assert.equal(stored.name, 'Dal tadka'); assert.equal(stored.calories, 130);
  assert.equal(stored.vitaminC, 12, 'the vitamin C that was not sent is kept');
  assert.deepEqual(stored.units.map((u) => [u.label, u.quantity]), [['bowl', 200]], 'the serving units that were not sent are kept');
  assert.equal(stored.protein, 8, 'protein that was not sent is kept');
  const clear = await call('PUT', `/api/foods/${id}`, { token: a.token, body: { name: 'Dal tadka', servingSize: 100, calories: 130, units: [] } });
  assert.equal(clear.status, 200);
  assert.deepEqual((await Food.findById(id).lean()).units, [], 'but units that ARE sent (even empty) are applied');
});

test('favourites: two people tapping at the same moment both stick, and the list on a shared food is bounded', { skip }, async () => {
  const a = await signup('fav-a@test.dev'); const b = await signup('fav-b@test.dev');
  const shared = await Food.create({ name: 'Shared rice', servingSize: 100, servingUnit: 'g', calories: 130 });
  const [x, y] = await Promise.all([call('PATCH', `/api/foods/${shared._id}/favorite`, { token: a.token }), call('PATCH', `/api/foods/${shared._id}/favorite`, { token: b.token })]);
  assert.equal(x.status, 200); assert.equal(y.status, 200);
  assert.equal((await Food.findById(shared._id).select('+favoriteBy').lean()).favoriteBy.length, 2, 'neither tap overwrote the other');
  const off = await call('PATCH', `/api/foods/${shared._id}/favorite`, { token: a.token });
  assert.equal(off.food.isFavorite, false);
  assert.equal((await Food.findById(shared._id).select('+favoriteBy').lean()).favoriteBy.length, 1);
  // the cap: with the list full, a new favourite pushes the oldest out instead of growing the document
  const ids = Array.from({ length: 5000 }, () => new mongoose.Types.ObjectId());
  await Food.updateOne({ _id: shared._id }, { $set: { favoriteBy: ids } });
  assert.equal((await call('PATCH', `/api/foods/${shared._id}/favorite`, { token: a.token })).status, 200);
  const after = (await Food.findById(shared._id).select('+favoriteBy').lean()).favoriteBy;
  assert.equal(after.length, 5000); assert.equal(String(after[after.length - 1]), String((await Food.findById(shared._id).select('+favoriteBy').lean()).favoriteBy.at(-1)));
  assert.ok(!after.some((x) => String(x) === String(ids[0])), 'the oldest favourite dropped off');
});

test('food search still ranks, marks favourites and custom foods, and builds the full shape for results', { skip }, async () => {
  const a = await signup('search-a@test.dev');
  const mine = await call('POST', '/api/foods', { token: a.token, body: { name: 'Zesty lentil soup', servingSize: 100, servingUnit: 'g', calories: 90 } });
  await Food.create({ name: 'Zesty lentil salad', servingSize: 100, servingUnit: 'g', calories: 150 });
  const fav = await call('PATCH', `/api/foods/${mine.food._id}/favorite`, { token: a.token });
  assert.equal(fav.food.isFavorite, true);
  const r = await call('GET', '/api/foods?search=zesty%20lentil', { token: a.token });
  assert.equal(r.status, 200);
  assert.equal(r.foods[0].name, 'Zesty lentil soup', 'my favourite custom food ranks first');
  assert.equal(r.foods[0].isCustom, true); assert.equal(r.foods[0].isFavorite, true);
  assert.ok(r.foods[0].micros && r.foods[0].confidence, 'the full client shape is present on results');
  assert.equal((await call('GET', '/api/foods?search=zesty&favorites=true', { token: a.token })).foods.length, 1);
});

test('a feedback tap cannot read another person\'s custom food name by its id', { skip }, async () => {
  const a = await signup('pref-a@test.dev'); const b = await signup('pref-b@test.dev');
  const secret = await call('POST', '/api/foods', { token: a.token, body: { name: 'My private recipe', servingSize: 100, servingUnit: 'g', calories: 100 } });
  const leak = await call('POST', '/api/food-prefs/feedback', { token: b.token, body: { kind: 'loved', foodId: secret.food._id } });
  assert.equal(leak.status, 400, 'no name is read from a food the person cannot see');
  const list = await call('GET', '/api/food-prefs/feedback', { token: b.token });
  assert.ok(!JSON.stringify(list.items || []).includes('private recipe'));
  const own = await call('POST', '/api/food-prefs/feedback', { token: a.token, body: { kind: 'loved', foodId: secret.food._id } });
  assert.equal(own.status, 201, 'the owner can still use their own food');
});
