// Several server instances against ONE MongoDB, with real processes (nothing here can be proven with a fake):
//  - only one instance runs a job tick (the lease), a crashed owner's lease expires, a live one is respected
//  - two real `node server.js` processes boot together, share data, migrate old companion ids once, and share rate limits (RATE_LIMIT_STORE=mongo)
//  - SIGTERM lets a request that is already running finish, then the process exits cleanly and stops accepting new connections
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret';
const SERVER_DIR = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mongoose, uri;
const children = [];

function spawnNode(args, env) {
  const c = spawn(process.execPath, args, { cwd: SERVER_DIR, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  c.out = ''; c.exited = new Promise((r) => c.on('exit', (code, signal) => { c.exitCode2 = code; c.signal2 = signal; r({ code, signal }); }));
  c.stdout.on('data', (d) => { c.out += d; }); c.stderr.on('data', (d) => { c.out += d; });
  children.push(c); return c;
}
const waitFor = async (fn, ms = 20000, what = 'condition') => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(100); } };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
async function http(port, method, p, body) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let j = {}; try { j = JSON.parse(t); } catch { /* not json */ } return { ...j, status: res.status };
}
const serverEnv = (port, extra = {}) => ({ PORT: String(port), MONGO_URI: uri, NODE_ENV: 'test', KEEP_AWAKE: 'false', SEED_FOODS: 'false', SEED_ACTIVITIES: 'false', WEEKLY_EMAIL_SCHEDULER: 'false', BACKUP_EMAIL_SCHEDULER: 'false', CLIENT_URL: 'http://localhost:5173', ...extra });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); uri = await dbHelper.start(); await mongoose.connect(uri); await mongoose.connection.dropDatabase();
  await require('../models/CoachLock').init();
});
test.after(async () => {
  for (const c of children) if (c.exitCode2 == null && c.signal2 == null) c.kill('SIGKILL');
  if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await dbHelper.stop();
});

test('two processes tick at the same moment: exactly one runs the job, the lease is released, and a later tick can run again', { skip }, async () => {
  const runs = mongoose.connection.collection('jobruns'); await runs.deleteMany({});
  const t1 = Date.now() + 4000, t2 = t1 + 5000;
  const env = { MONGO_URI: uri, TICK_AT: `${t1},${t2}`, JOB_MS: '1500', EXIT_AT: String(t2 + 4000) };
  const a = spawnNode(['test/helpers/schedulerInstance.js'], env), b = spawnNode(['test/helpers/schedulerInstance.js'], env);
  await waitFor(() => a.out.includes('READY') && b.out.includes('READY'), 15000, 'both instances to connect');
  await waitFor(async () => (await runs.countDocuments({ finishedAt: { $exists: true } })) >= 1, 15000, 'the first tick to finish');
  await sleep(500);
  assert.equal(await runs.countDocuments(), 1, 'the second instance skipped the tick (it must not run the job at the same time)');
  assert.equal(await mongoose.model('CoachLock').countDocuments({ userId: new mongoose.Types.ObjectId('000000000000000000000a01') }), 0, 'the lease was released when the job finished');
  await waitFor(async () => (await runs.countDocuments({ finishedAt: { $exists: true } })) >= 2, 15000, 'the second tick to finish');
  const all = await runs.find({}).sort({ startedAt: 1 }).toArray();
  assert.equal(all.length, 2, 'one run per tick, never two');
  assert.ok(all[1].startedAt >= all[0].finishedAt, 'runs never overlap');
  await Promise.all([a.exited, b.exited]);
  assert.equal(a.exitCode2, 0); assert.equal(b.exitCode2, 0);
});

test('a crashed instance cannot block the job forever (expired lease is taken over), but a live lease is respected', { skip }, async () => {
  const Lock = mongoose.model('CoachLock'); const key = new mongoose.Types.ObjectId('000000000000000000000a01'); await Lock.deleteMany({ userId: key });
  const { startSchedulers } = require('../lib/schedulers');
  let ran = 0; const mk = () => startSchedulers({ mongoose, env: { BACKUP_EMAIL_SCHEDULER: 'false' }, days: null, intervalMs: 1e9, firstTickMs: { weekly: 1e9, backup: 1e9 }, jobs: { weekly: async () => { ran += 1; } } });
  const s = mk();
  await Lock.create({ userId: key, owner: 'dead-instance', until: new Date(Date.now() + 60_000) });
  await s.ticks.weekly(); assert.equal(ran, 0, 'another instance holds a live lease: skip');
  await Lock.updateOne({ userId: key }, { $set: { until: new Date(Date.now() - 1000) } });
  await s.ticks.weekly(); assert.equal(ran, 1, 'the owner died and its lease ran out: take over');
  assert.equal(await Lock.countDocuments({ userId: key }), 0);
  s.stop();
});

test('the day rule still applies: a Monday job does not run on a Tuesday, and WEEKLY_EMAIL_SCHEDULER=false switches it off', { skip }, async () => {
  const { startSchedulers } = require('../lib/schedulers');
  let ran = 0; const jobs = { weekly: async () => { ran += 1; } };
  const base = { mongoose, intervalMs: 1e9, firstTickMs: { weekly: 1e9, backup: 1e9 }, jobs };
  const tue = startSchedulers({ ...base, env: { BACKUP_EMAIL_SCHEDULER: 'false' }, now: () => new Date('2026-12-08T10:00:00Z') });
  await tue.ticks.weekly(); assert.equal(ran, 0); tue.stop();
  const mon = startSchedulers({ ...base, env: { BACKUP_EMAIL_SCHEDULER: 'false' }, now: () => new Date('2026-12-07T10:00:00Z') });
  await mon.ticks.weekly(); assert.equal(ran, 1); mon.stop();
  const off = startSchedulers({ ...base, env: { WEEKLY_EMAIL_SCHEDULER: 'false', BACKUP_EMAIL_SCHEDULER: 'false' } });
  assert.equal(off.ticks.weekly, undefined); off.stop();
});

test('two real server.js processes: shared data, one migration of old companion ids, shared rate limits, and SIGTERM lets a running request finish', { skip }, async () => {
  const User = require('../models/User'), Collection = require('../models/Collection'), FoodPreference = require('../models/FoodPreference');
  const { LEGACY_WHO } = require('../lib/companions');
  const oldFor = (who) => Object.keys(LEGACY_WHO).find((k) => LEGACY_WHO[k] === who);   // an old id that maps onto this companion (the old names live only in lib/companions.js)
  const [oldSunny, oldBlaze] = [oldFor('sunny'), oldFor('blaze')];
  const legacyUser = new mongoose.Types.ObjectId();
  await Collection.create({ userId: legacyUser, owned: [`${oldSunny}/hype-0`, 'sunny/hype-0', `${oldBlaze}/lift-1`], recent: [{ id: `${oldSunny}/hype-0`, at: new Date() }] });
  await FoodPreference.create({ userId: legacyUser, coach: { who: oldBlaze } });

  const [pa, pb] = [await freePort(), await freePort()];
  const extra = { RATE_LIMIT_STORE: 'mongo' };
  const a = spawnNode(['server.js'], serverEnv(pa, extra)), b = spawnNode(['server.js'], serverEnv(pb, extra));
  const healthy = (p) => async () => { try { return (await http(p, 'GET', '/api/health')).db === 'connected'; } catch { return false; } };
  await waitFor(healthy(pa), 30000, 'instance A'); await waitFor(healthy(pb), 30000, 'instance B');

  // both booted together and ran the companion migration: converted once, nothing lost, no warning, no duplicates
  await waitFor(async () => (await Collection.findOne({ userId: legacyUser })).owned.every((x) => !x.startsWith(`${oldSunny}/`) && !x.startsWith(`${oldBlaze}/`)), 20000, 'the migration');
  const col = await Collection.findOne({ userId: legacyUser }).lean();
  assert.deepEqual([...col.owned].sort(), ['blaze/lift-1', 'sunny/hype-0']);
  assert.equal(col.recent[0].id, 'sunny/hype-0');
  assert.equal((await FoodPreference.findOne({ userId: legacyUser }).lean()).coach.who, 'blaze');
  assert.ok(!/warning/i.test(a.out + b.out), `no boot warnings from either instance:\n${a.out}\n${b.out}`);

  // data written through A is read through B (one database)
  const su = await http(pa, 'POST', '/api/auth/signup', { name: 'M', email: 'multi@test.dev', password: 'password123', ageConfirmed: true });
  assert.equal(su.status, 201);
  assert.equal((await http(pb, 'POST', '/api/auth/login', { email: 'multi@test.dev', password: 'password123' })).status, 200);

  // the per-person login limit is 5 per 15 minutes: alternating between the two instances, the 6th attempt is refused (memory stores would allow 10)
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await http(i % 2 ? pa : pb, 'POST', '/api/auth/login', { email: 'ratelimit@test.dev', password: 'wrong-password' })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429], 'one shared count across instances');

  // SIGTERM while a request is half-sent: the request still completes with a real answer, then the process exits 0 and stops listening; B is unaffected
  const body = JSON.stringify({ email: 'inflight@test.dev', password: 'wrong-password' });
  const sock = net.connect(pa, '127.0.0.1'); let reply = ''; sock.on('data', (d) => { reply += d; });
  await new Promise((r) => sock.once('connect', r));
  sock.write(`POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body.slice(0, 10)}`);
  await sleep(300);
  a.kill('SIGTERM');
  await sleep(700);
  assert.equal(a.exitCode2 == null && a.signal2 == null, true, 'the instance is still alive while a request is running');
  assert.match(a.out, /Shutting down \(SIGTERM\)/);
  sock.write(body.slice(10));
  await waitFor(() => /\r\n\r\n[\s\S]*success/.test(reply), 10000, 'the in-flight answer');
  assert.match(reply, /^HTTP\/1\.1 401/, 'the half-sent request finished normally (wrong password = 401), it was not cut off');
  const done = await a.exited;
  assert.equal(done.code, 0, 'clean exit');
  await assert.rejects(() => http(pa, 'GET', '/api/health'), 'no new connections after shutdown');
  assert.equal((await http(pb, 'GET', '/api/health')).status, 200, 'the other instance keeps serving');
  b.kill('SIGTERM'); assert.equal((await b.exited).code, 0);
  assert.ok(await User.findOne({ email: 'multi@test.dev' }));
});
