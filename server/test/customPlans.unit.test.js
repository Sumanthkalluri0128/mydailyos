// The person's own workout plans, shared by web and phone: the cleaning rules, and the route (against an in-memory stand-in for the model).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cleanPlans, cleanSource, forPhone, MAX_PLANS } = require('../lib/customPlans');

const plan = (id, over = {}) => ({ id, name: 'Push pull', createdAt: 5, days: [
  { dow: 1, title: 'Push', items: [{ id: 'machine-chest-press', name: 'Machine Chest Press', cat: 'Chest', unit: 'reps', sets: 3, reps: '8-12' }, { id: 'x-weird', name: 'Weird', cat: 'Core', unit: 'sec', sets: 2, reps: '30' }], warm: [{ id: 'w1', name: 'Arm circles', dose: '1 min' }], cool: [] },
  { dow: 3, title: 'Rest-ish', items: [], warm: [], cool: [] } ], ...over });

test('cleaning keeps what is good and drops what is not', () => {
  const out = cleanPlans([plan('cp-1'), plan('cp-1'), { id: 'bad id!' }, null, plan('cp-2', { name: '   ' })]);
  assert.deepEqual(out.map((p) => p.id), ['cp-1', 'cp-2']);                    // duplicate and bad ids dropped
  assert.equal(out[1].name, 'My plan');
  assert.equal(out[0].days.length, 7);                                          // always seven day slots
  assert.equal(out[0].days[0].items[0].cat, 'chest');                           // lower-cased
  assert.deepEqual(cleanPlans('nope'), []);
});
test('limits: 12 plans, 20 exercises a day, sets 1-10, reps readable', () => {
  assert.equal(cleanPlans(Array.from({ length: 30 }, (_, i) => plan(`cp-${i}`))).length, MAX_PLANS);
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, name: `E${i}`, sets: 99, reps: 'abc' }));
  const d = cleanPlans([plan('cp-1', { days: [{ dow: 2, title: 'T', items }] })])[0].days[1];
  assert.equal(d.items.length, 20); assert.equal(d.items[0].sets, 10); assert.equal(d.items[0].reps, '8');
});
test('source: only auto, classic or custom:<id>', () => {
  assert.equal(cleanSource('auto'), 'auto'); assert.equal(cleanSource('custom:cp-1'), 'custom:cp-1');
  assert.equal(cleanSource('custom:'), ''); assert.equal(cleanSource('smart'), ''); assert.equal(cleanSource(null), '');
});
test('for the phone, exercise ids the apps name differently use the phone name; unknown ones are untouched', () => {
  const out = forPhone(cleanPlans([plan('cp-1')]));
  assert.deepEqual(out[0].days[0].items.map((i) => i.id), ['chest-press-machine', 'x-weird']);
});

// ---- the route, with the model and the sign-in swapped for in-memory stand-ins
const rows = new Map();
class FakeSet {
  constructor(o = {}) { Object.assign(this, { plans: [], removed: [], source: 'auto', plansAt: 0, sourceAt: 0 }, o); }
  markModified() {}
  async save() { rows.set(String(this.userId), JSON.parse(JSON.stringify(this))); return this; }
  toObject() { return JSON.parse(JSON.stringify(this)); }
  static findOne({ userId }) { const r = rows.get(String(userId)); const doc = r ? new FakeSet(r) : null; const p = Promise.resolve(doc); p.lean = () => Promise.resolve(r ? JSON.parse(JSON.stringify(r)) : null); return p; }
}
const reqPath = (p) => require.resolve(path.join(__dirname, p));
require.cache[reqPath('../models/CustomPlanSet.js')] = { id: 'm', filename: reqPath('../models/CustomPlanSet.js'), loaded: true, exports: FakeSet };
require.cache[reqPath('../middleware/auth.js')] = { id: 'a', filename: reqPath('../middleware/auth.js'), loaded: true, exports: { requireAuth: (req, _res, next) => { req.user = { id: req.headers['x-user'] || 'u1' }; next(); } } };
const express = require('express');
let server, base;
test.before(async () => {
  const app = express(); app.use(express.json()); app.use('/api/custom-plans', require('../routes/customPlanRoutes'));
  app.use((err, _req, res, _next) => res.status(err.status || err.statusCode || 500).json({ success: false, message: err.message }));
  await new Promise((r) => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));
const call = async (method, p, body, user = 'u1') => { const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'x-user': user }, body: body ? JSON.stringify(body) : undefined }); return { status: res.status, ...(await res.json()) }; };

test('a person with nothing saved gets an empty, automatic answer', async () => {
  const r = await call('GET', '/api/custom-plans', null, 'fresh');
  assert.equal(r.status, 200); assert.deepEqual(r.plans, []); assert.equal(r.source, 'auto');
});
test('save plans and the plan in use; the other device reads the same, the phone with its own exercise ids', async () => {
  const put = await call('PUT', '/api/custom-plans', { plans: [plan('cp-1')], source: 'custom:cp-1' });
  assert.equal(put.status, 200); assert.equal(put.source, 'custom:cp-1'); assert.ok(put.plansAt > 0 && put.sourceAt > 0);
  const web = await call('GET', '/api/custom-plans');
  assert.equal(web.plans[0].days[0].items[0].id, 'machine-chest-press');
  const phone = await call('GET', '/api/custom-plans?for=phone');
  assert.equal(phone.plans[0].days[0].items[0].id, 'chest-press-machine');
  assert.equal(phone.source, 'custom:cp-1');
});
test('changing only the source (the phone) leaves the plans alone', async () => {
  const r = await call('PUT', '/api/custom-plans', { source: 'classic' });
  assert.equal(r.source, 'classic'); assert.equal(r.plans.length, 1);
});
test('deleting a plan is remembered, and a plan in use that is deleted falls back to auto', async () => {
  await call('PUT', '/api/custom-plans', { source: 'custom:cp-1' });
  const r = await call('PUT', '/api/custom-plans', { plans: [] });
  assert.deepEqual(r.removed, ['cp-1']); assert.equal(r.source, 'auto');
});
test('a source naming a plan that does not exist falls back to auto; rubbish is refused', async () => {
  const r = await call('PUT', '/api/custom-plans', { source: 'custom:ghost' });
  assert.equal(r.status, 200); assert.equal(r.source, 'auto');
  assert.equal((await call('PUT', '/api/custom-plans', { source: 'hacker' })).status, 400);
  assert.equal((await call('PUT', '/api/custom-plans', {})).status, 400);
});
test('people never see each other\'s plans', async () => {
  await call('PUT', '/api/custom-plans', { plans: [plan('cp-mine')] }, 'alice');
  assert.deepEqual((await call('GET', '/api/custom-plans', null, 'bob')).plans, []);
  assert.equal((await call('GET', '/api/custom-plans', null, 'alice')).plans.length, 1);
});
