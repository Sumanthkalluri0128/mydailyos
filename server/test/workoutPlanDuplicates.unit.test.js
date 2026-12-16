// The workout planner's duplicate rules through the real router over HTTP, with auth and the WorkoutPlanItem model stubbed in memory (no MongoDB).
// The scenarios are shared with workoutPlanDuplicates.integration.test.js, which runs the same ones against a real database. This stub copies what the
// routes rely on: filters on equality and $gte/$lte, sort, select, lean, create with the unique (userId, clientId) index, and documents that can save().
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { scenarios } = require('./helpers/workoutPlanDupScenarios');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const authPath = require.resolve('../middleware/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { requireAuth: (req, res, next) => { req.user = { id: String(req.get('x-user')) }; next(); } } };
const WorkoutPlanItem = require('../models/WorkoutPlanItem');
const ActivityLog = require('../models/ActivityLog');

let rows = [], seq = 0;
const matches = (row, q) => Object.entries(q).every(([k, want]) => {
  const have = row[k];
  if (want && typeof want === 'object' && ('$gte' in want || '$lte' in want)) return (!('$gte' in want) || have >= want.$gte) && (!('$lte' in want) || have <= want.$lte);
  return String(have) === String(want);
});
function query(q, single) {
  let order = null, lean = false;
  const run = () => {
    let out = rows.filter((r) => matches(r, q));
    if (order) out = out.sort((a, b) => { for (const [k, dir] of Object.entries(order)) { if (a[k] !== b[k]) return (a[k] < b[k] ? -1 : 1) * dir; } return 0; });
    if (single) { const one = out[0] || null; return one && lean ? { ...one } : one; }
    return lean ? out.map((r) => ({ ...r })) : out;
  };
  const api = { sort(o) { order = o; return api; }, select() { return api; }, limit() { return api; }, lean() { lean = true; return api; }, then: (res, rej) => Promise.resolve().then(run).then(res, rej) };
  return api;
}
const makeRow = (d) => ({ status: 'planned', doneAt: null, movedFrom: '', seriesId: '', note: '', exercises: [], minutes: 0, ...d, _id: String(++seq).padStart(24, '0'), createdAt: seq, save: async () => {} });
WorkoutPlanItem.find = (q) => query(q, false);
WorkoutPlanItem.findOne = (q) => query(q, true);
WorkoutPlanItem.countDocuments = async (q) => rows.filter((r) => matches(r, q)).length;
WorkoutPlanItem.create = async (d) => {
  if (d.clientId && rows.some((r) => String(r.userId) === String(d.userId) && r.clientId === d.clientId)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
  const row = makeRow(d); rows.push(row); return row;
};
ActivityLog.find = () => query({ _none: 1 }, false);        // no exercise log: nothing is matched as done

let server, base;
const h = {
  alice: 'alice', bob: 'bob', carol: 'carol',
  plus(n) { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
  get today() { return this.plus(0); },
  async call(who, method, path, body) {
    const res = await fetch(base + path, { method, headers: { 'x-user': who, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  },
  async fill(who, n, date) { for (let i = 0; i < n; i += 1) rows.push(makeRow({ userId: who, date, kind: 'custom', title: `Filler ${i}` })); },
};

test.before(async () => {
  const app = express(); app.use(express.json()); app.use('/api/workout-plan', require('../routes/workoutPlanRoutes'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, message: err.message })); // eslint-disable-line no-unused-vars
  await new Promise((r) => { server = http.createServer(app).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
for (const [name, fn] of scenarios()) test(name, () => fn(h));

test('the stub itself: unique clientId per person, and equality / range filters (so the scenarios above mean something)', async () => {
  rows = [];
  await WorkoutPlanItem.create({ userId: 'u1', clientId: 'x', date: '2026-12-20', title: 't' });
  await assert.rejects(() => WorkoutPlanItem.create({ userId: 'u1', clientId: 'x', date: '2026-12-21', title: 't' }), { code: 11000 });
  await WorkoutPlanItem.create({ userId: 'u2', clientId: 'x', date: '2026-12-22', title: 't' });
  assert.equal((await WorkoutPlanItem.find({ userId: 'u1', date: { $gte: '2026-12-20', $lte: '2026-12-21' } }).lean()).length, 1);
  assert.equal((await WorkoutPlanItem.find({ date: { $gte: '2026-12-21' } }).lean()).length, 1);
  assert.equal(await WorkoutPlanItem.countDocuments({ userId: 'u2' }), 1);
});
