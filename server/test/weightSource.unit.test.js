// Weight has ONE source of truth, the WeightLog. No database: the model calls are replaced by a small in-memory store, the real routes run over HTTP.
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const mongoose = require('mongoose');

const authPath = require.resolve('../middleware/auth');
const UID = '507f1f77bcf86cd799439011';
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { requireAuth: (req, res, next) => { req.user = { id: UID }; next(); } } };
const Profile = require('../models/Profile');
const WeightLog = require('../models/WeightLog');
const CoachState = require('../models/CoachState');

let logs = [];
let profile = null;
const chain = (get) => {
  const q = { sort: () => q, limit: () => q, select: () => q, lean: () => q, then: (ok, no) => Promise.resolve().then(get).then(ok, no) };
  return q;
};
const match = (row, f) => Object.entries(f).every(([k, want]) => {
  if (k === 'userId') return true;
  const have = row[k];
  if (want && typeof want === 'object') {
    if (want.$in) return want.$in.includes(have ?? '');
    if (want.$ne !== undefined) return String(have) !== String(want.$ne);
    return (want.$gte === undefined || have >= want.$gte) && (want.$lte === undefined || have <= want.$lte);
  }
  return String(have) === String(want);
});
const found = (f) => logs.filter((l) => match(l, f)).sort((a, b) => b.date.localeCompare(a.date));
const doc = (row) => Object.assign(row, { save: async () => row, toObject: () => ({ ...row }) });

WeightLog.find = (f) => chain(() => found(f));
WeightLog.findOne = (f) => chain(() => found(f)[0] || null);
WeightLog.exists = async () => logs.length > 0;
WeightLog.create = async (d) => { const row = doc({ _id: new mongoose.Types.ObjectId().toString(), scaleId: '', ...d }); logs.push(row); return row; };
WeightLog.deleteMany = async () => {};
WeightLog.findOneAndDelete = async (f) => { const row = found(f)[0] || null; logs = logs.filter((l) => l !== row); return row; };

const setPaths = (target, set) => {
  for (const [k, val] of Object.entries(set || {})) {
    const parts = k.split('.');
    let o = target;
    while (parts.length > 1) { const p = parts.shift(); o = o[p] || (o[p] = {}); }
    o[parts[0]] = val;
  }
};
Profile.findOne = () => chain(() => profile);
Profile.findOneAndUpdate = async (f, u) => { profile = profile || { _id: 'p', userId: UID, goals: {} }; setPaths(profile, u.$set); return profile; };
Profile.updateOne = async (f, u) => { if (profile) setPaths(profile, u.$set); };
CoachState.updateOne = async () => {};

const app = express();
app.use(express.json());
app.use('/api/weight', require('../routes/weightRoutes'));
app.use('/api/profile', require('../routes/profileRoutes'));
let server;
let base;
test.before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());
test.beforeEach(() => { logs = []; profile = null; });

const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const weigh = (weightKg, date = '2026-12-10') => call('POST', '/api/weight', { date, weightKg });

test('deleting the only weigh-in keeps the profile weight', async () => {
  const made = await weigh(82);
  assert.strictEqual(profile.currentWeightKg, 82);
  const gone = await call('DELETE', `/api/weight/${made.body.log._id}`);
  assert.strictEqual(gone.status, 200);
  assert.strictEqual(logs.length, 0);
  assert.strictEqual(profile.currentWeightKg, 82);
});

test('a stale profile form does not revert a newer weigh-in', async () => {
  await weigh(82, '2026-12-01');
  await weigh(79);
  const r = await call('PATCH', '/api/profile', { name: 'A', currentWeightKg: 82, today: '2026-12-11' });
  assert.strictEqual(r.status, 200, r.body.message);
  assert.strictEqual(profile.currentWeightKg, 79);
  assert.strictEqual(profile.name, 'A');
  assert.strictEqual(logs.length, 2);
});

test('the first weight sent to the profile also becomes a weigh-in; an empty one clears nothing', async () => {
  const r = await call('PATCH', '/api/profile', { currentWeightKg: 75, today: '2026-12-11' });
  assert.strictEqual(r.status, 200, r.body.message);
  assert.deepStrictEqual(logs.map((l) => [l.date, l.weightKg]), [['2026-12-11', 75]]);
  await call('PATCH', '/api/profile', { currentWeightKg: null });
  assert.strictEqual(profile.currentWeightKg, 75);
});

test('saving the same weight twice creates no second weigh-in', async () => {
  assert.strictEqual((await weigh(80)).status, 201);
  const again = await weigh(80);
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.body.updated, true);
  assert.strictEqual(logs.length, 1);
});

test('450 kg is rejected everywhere the server takes a weight; 400 is accepted', async () => {
  assert.strictEqual((await weigh(450)).status, 400);
  assert.strictEqual((await call('PATCH', '/api/profile', { currentWeightKg: 450 })).status, 400);
  assert.strictEqual((await call('PATCH', '/api/profile', { goals: { targetWeightKg: 450 } })).status, 400);
  assert.strictEqual(logs.length, 0);
  assert.ok(new WeightLog({ userId: UID, date: '2026-12-10', weightKg: 450 }).validateSync()?.errors.weightKg);
  assert.ok(new Profile({ userId: UID, currentWeightKg: 450 }).validateSync()?.errors.currentWeightKg);
  assert.ok(new Profile({ userId: UID, goals: { targetWeightKg: 450 } }).validateSync()?.errors['goals.targetWeightKg']);
  assert.strictEqual((await weigh(400)).status, 201);
});

test('there is no default body weight', async () => {
  const { bodyKg, bodyKgOf } = require('../lib/bodyWeight');
  assert.strictEqual(bodyKgOf(null), 0);
  assert.strictEqual(await bodyKg(UID), 0);
});
