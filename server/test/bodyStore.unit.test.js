// ONE store for body measurements, through the REAL health-logs and body-plan routers over HTTP.
// Only the database is faked (one in-memory HealthLog shared by both routers, so a write by one is read by the other). No MongoDB needed.
// Covers: a waist typed the way the Gym log now saves it shows on the Health page and changes the body plan; the same day twice updates;
// an older queued reading never wins; offline replays and the one-time migration add nothing twice; one range per type.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const authPath = require.resolve('../middleware/auth');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { requireAuth: (req, res, next) => { req.user = { id: 'u1' }; next(); } } };
const Profile = require('../models/Profile');
const HealthLog = require('../models/HealthLog');
const WeightLog = require('../models/WeightLog');
const ActivityLog = require('../models/ActivityLog');
const BodyPlanSession = require('../models/BodyPlanSession');
const Readiness = require('../models/Readiness');
const CoachState = require('../models/CoachState');
const T = require('../lib/bodyTape');

// ---------------------------------------------------------------- in-memory HealthLog
let rows = [], tick = 0, dirty = 0;
const val = (r, k) => r[k];
const matches = (q, r) => Object.entries(q).every(([k, w]) => {
  const g = val(r, k);
  if (w && typeof w === 'object' && !(w instanceof Date)) {
    if ('$in' in w) return w.$in.includes(g);
    if ('$gte' in w && !(g >= w.$gte)) return false;
    if ('$lte' in w && !(g <= w.$lte)) return false;
    return true;
  }
  return String(g) === String(w);
});
const cursor = (list) => {
  const c = {
    sort(spec) { list = [...list].sort((a, b) => { for (const [k, d] of Object.entries(spec)) { const x = a[k], y = b[k]; if (x < y) return -d; if (x > y) return d; } return 0; }); return c; },
    limit(n) { list = list.slice(0, n); return c; }, select() { return c; },
    lean: async () => (Array.isArray(list) ? list.map((r) => ({ ...r })) : list),
    then: (res, rej) => Promise.resolve(list[0] ? { ...list[0] } : null).then(res, rej),
  };
  return c;
};
HealthLog.find = (q = {}) => { const list = rows.filter((r) => matches(q, r)); const c = cursor(list); c.then = undefined; return c; };
HealthLog.findOne = (q = {}) => { const list = rows.filter((r) => matches(q, r)); const c = cursor(list); const lean = c.lean; c.lean = async () => { const r = await lean(); return r[0] || null; }; return c; };
HealthLog.create = async (d) => {
  if (d.clientId && rows.some((r) => r.userId === d.userId && r.clientId === d.clientId)) { const e = new Error('E11000 duplicate key'); e.code = 11000; throw e; }
  tick += 1; const row = { _id: `id${tick}`, ...d, createdAt: new Date(1e12 + tick * 1000), updatedAt: new Date(1e12 + tick * 1000) }; rows.push(row); return { ...row };
};
HealthLog.findOneAndUpdate = async (q, u) => { const r = rows.find((x) => x._id === q._id); if (!r) return null; Object.assign(r, u.$set); tick += 1; r.updatedAt = new Date(1e12 + tick * 1000); return { ...r }; };
HealthLog.deleteOne = async (q) => { const n = rows.length; rows = rows.filter((r) => r._id !== String(q._id)); return { deletedCount: n - rows.length }; };

// ---------------------------------------------------------------- the rest of what the two routers read
const store = { profile: null };
const chain = (r) => ({ sort() { return this; }, limit() { return this; }, select() { return this; }, lean: async () => r });
BodyPlanSession.find = () => chain([]); WeightLog.find = () => chain([]); Readiness.find = () => chain([]); ActivityLog.find = () => chain([]);
CoachState.updateOne = async () => { dirty += 1; return {}; };
Profile.findOne = () => { const q = { select() { return q; }, lean: async () => store.profile, then: (res, rej) => Promise.resolve(store.profile).then(res, rej) }; return q; };
Profile.updateOne = async () => ({}); Profile.findOneAndUpdate = async () => store.profile;
const healthRouter = require('../routes/healthRoutes');
const planRouter = require('../routes/bodyPlanRoutes');

const base = { sex: 'male', age: 30, heightCm: 178, currentWeightKg: 90, activityLevel: 'moderate', goals: { bodyType: 'athletic' } };
let server, root;
test.before(async () => {
  const app = express(); app.use(express.json());
  app.use('/api/health-logs', healthRouter); app.use('/api/body-plan', planRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ success: false, message: err.message })); // eslint-disable-line no-unused-vars
  await new Promise((r) => { server = http.createServer(app).listen(0, r); });
  root = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());
test.beforeEach(() => { rows = []; tick = 0; dirty = 0; store.profile = JSON.parse(JSON.stringify(base)); });

const send = async (method, path, body) => { const r = await fetch(`${root}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; };
const post = (b) => send('POST', '/health-logs', b);
const list = async (type) => (await send('GET', `/health-logs?type=${type}`)).logs;
const plan = async () => (await send('GET', '/body-plan')).plan;
// What the Gym log Body tab (and every other entry screen) now sends: the shared helper's writes.
const typed = (values, date, nowMs) => T.buildTapeWrites(values, { date, nowMs }).writes;
const TODAY = '2026-12-17';

test('a waist typed in the Gym log shows on the Health page and changes the body plan', async () => {
  const before = await plan();
  assert.ok(before.tape.some((t) => t.type === 'waist') && before.tape.some((t) => t.type === 'neck'), 'the plan asks for waist and neck');
  assert.equal(before.body.bodyFatSource, 'estimate');
  for (const w of typed({ waist: '90', neck: '38' }, TODAY)) assert.equal((await post(w)).status, 201);
  const health = await list('waist');                               // the Health page reads exactly this
  assert.deepEqual(health.map((l) => [l.date, l.value]), [[TODAY, 90]]);
  const after = await plan();
  assert.ok(!after.tape.some((t) => t.type === 'waist' || t.type === 'neck'), 'the plan no longer asks for them');
  assert.equal(after.body.bodyFatSource, 'tape');
  assert.equal(after.body.bodyFatPct, T.navyBodyFat({ sex: 'male', heightCm: 178, waistCm: 90, neckCm: 38 }));
  assert.ok(dirty > 0, 'the coach is told a body measurement changed');
  const body = await send('GET', '/health-logs/body');              // the Gym log Body tab reads exactly this
  const view = T.buildTapeView(body.logs);
  assert.deepEqual(view.byDate[TODAY].sites, { waist: 90, neck: 38 });
});

test('entering the same type twice on one day updates the one row', async () => {
  const [w1] = typed({ waist: '90' }, TODAY, Date.parse('2026-12-17T08:00:00Z'));
  const [w2] = typed({ waist: '89.2' }, TODAY, Date.parse('2026-12-17T09:00:00Z'));
  const a = await post(w1), b = await post(w2);
  assert.deepEqual([a.status, b.status, b.updated], [201, 200, true]);
  const logs = await list('waist');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].value, 89.2);
  assert.equal(rows.length, 1);
});

test('an older queued reading never overwrites a newer one, and replaying a queued reading adds nothing', async () => {
  const [newer] = typed({ waist: '89' }, TODAY, Date.parse('2026-12-17T09:00:00Z'));
  const [older] = typed({ waist: '91' }, TODAY, Date.parse('2026-12-17T07:00:00Z'));
  await post(newer);
  const late = await post(older);                                    // the phone was offline: its older reading arrives afterwards
  assert.equal(late.kept, 'older');
  assert.equal((await list('waist'))[0].value, 89);
  for (let i = 0; i < 3; i += 1) await post({ ...newer, clientId: `w-${i}` });   // the queue replays the same reading (even with other client ids)
  assert.equal(rows.length, 1);
  assert.equal((await list('waist'))[0].value, 89);
});

test('two requests racing for the same day end as one row', async () => {
  const [w] = typed({ waist: '90' }, TODAY);
  const res = await Promise.all([post(w), post({ ...w, value: 90 }), post(w)]);
  assert.ok(res.every((r) => r.status === 200 || r.status === 201));
  assert.equal(rows.filter((r) => r.type === 'waist').length, 1);
});

test('older rows that already have several entries for a day: the newest is updated, none are added or removed', async () => {
  rows.push({ _id: 'old1', userId: 'u1', type: 'waist', date: TODAY, value: 91, createdAt: new Date(1), updatedAt: new Date(1) }, { _id: 'old2', userId: 'u1', type: 'waist', date: TODAY, value: 90, createdAt: new Date(2), updatedAt: new Date(2) });
  tick = 10;
  const [w] = typed({ waist: '89' }, TODAY);
  await post(w);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.value).sort(), [89, 91]);
});

test('left and right arm and thigh are their own types and count as having an arm / thigh reading', async () => {
  assert.ok((await plan()).tape.some((t) => t.type === 'arm'));
  for (const w of typed({ armL: '33', armR: '33.5', thighL: '58', thighR: '58.5', calf: '38', shoulders: '115', forearm: '28' }, TODAY)) assert.equal((await post(w)).status, 201);
  const p = await plan();
  assert.ok(!p.tape.some((t) => t.type === 'arm' || t.type === 'thigh'));
  const trends = await send('GET', `/health-logs/measure-trends?today=${TODAY}`);
  for (const t of ['armL', 'armR', 'thighL', 'thighR', 'calf', 'shoulders', 'forearm']) assert.ok(trends.types[t], `${t} has a trend`);
});

test('one valid range per type, the same one everywhere', async () => {
  for (const t of T.BODY_TYPES) {
    const [lo, hi] = T.RANGES[t];
    assert.equal((await post({ type: t, date: TODAY, value: lo - 0.5 })).status, 400, `${t} below ${lo}`);
    assert.equal((await post({ type: t, date: TODAY, value: hi + 0.5 })).status, 400, `${t} above ${hi}`);
    assert.equal((await post({ type: t, date: TODAY, value: lo })).status, 201, `${t} at ${lo}`);
  }
  assert.equal((await post({ type: 'waist', date: '2026-12-16', value: 25 })).status, 400, 'a value the Gym log used to accept (5 to 300) is refused now');
});

test('body fat is one entry type: logged wins unless the tape is newer, and the plan shows it', async () => {
  for (const w of typed({ waist: '90', neck: '38' }, '2026-12-10')) await post(w);
  await post({ type: 'bodyFat', date: '2026-12-12', value: 17.5, source: 'manual' });
  let p = await plan();
  assert.deepEqual([p.body.bodyFatPct, p.body.bodyFatSource], [17.5, 'logged']);
  for (const w of typed({ waist: '88' }, '2026-12-15')) await post(w);   // a newer waist: the tape estimate rests on newer data
  p = await plan();
  assert.equal(p.body.bodyFatSource, 'tape');
  assert.equal(p.body.bodyFatPct, T.navyBodyFat({ sex: 'male', heightCm: 178, waistCm: 88, neckCm: 38 }));
});

test('the one-time migration: runs twice safely, never overwrites, counts what differs, and a second device adds nothing', async () => {
  const local = [{ id: 'b1', date: '2026-11-01', at: Date.parse('2026-11-01T07:00:00Z'), sites: { waist: 92, bicepL: 33, thighL: 58 }, bodyFat: 20 }, { id: 'b2', date: '2026-11-08', at: Date.parse('2026-11-08T07:00:00Z'), sites: { waist: 91, neck: 38 } }];
  await post({ type: 'waist', date: '2026-11-08', value: 90.5, source: 'manual' });          // the Health page already had a waist for that day
  const apiPost = async (w) => { const r = await post(w); if (r.status >= 400) { const e = new Error(r.message); e.status = r.status; throw e; } return r; };
  const r1 = await T.runTapeMigration({ records: local, post: apiPost });
  assert.deepEqual([r1.moved, r1.existed, r1.differs, r1.complete], [5, 1, 1, true]);
  const n = rows.length;
  assert.equal((await list('waist')).find((l) => l.date === '2026-11-08').value, 90.5, 'the Health page value is kept');
  const r2 = await T.runTapeMigration({ records: local, post: apiPost });                    // run again (same device, or a second device with the same records)
  assert.deepEqual([r2.moved, r2.existed, r2.complete], [0, 6, true]);
  assert.equal(rows.length, n, 'no row added by the second run');
  const sameDayOtherId = [{ ...local[0], id: 'other-device-id' }];                           // another device's copy of the same day under a different record id
  const r3 = await T.runTapeMigration({ records: sameDayOtherId, post: apiPost });
  assert.equal(r3.moved, 0);
  assert.equal(rows.length, n);
  // and an edit after the migration still updates in place
  await post({ type: 'waist', date: '2026-11-01', value: 91.5, source: 'manual', measuredAt: new Date().toISOString() });
  assert.equal(rows.length, n);
  assert.equal((await list('waist')).find((l) => l.date === '2026-11-01').value, 91.5);
});
