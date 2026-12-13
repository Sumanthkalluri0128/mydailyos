// "Has anything of mine changed?" (GET /api/sync/version) lets an open app notice a change made on the other device.
// It must move on a real write, stay put on a read or a compute-only POST, and stay per person.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const C = require('../lib/userCache');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, alice, bob;
async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, cacheControl: res.headers.get('cache-control'), ...json };
}
const version = async (t) => (await call(t, 'GET', '/api/sync/version')).v;
const settle = () => new Promise((r) => setTimeout(r, 30));   // the bump runs on the response's "finish"

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = (await call(null, 'POST', '/api/auth/signup', { name: 'A', email: 'a-ver@test.dev', password: 'password123' })).token;
  bob = (await call(null, 'POST', '/api/auth/signup', { name: 'B', email: 'b-ver@test.dev', password: 'password123' })).token;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('version: needs sign-in, is never cached, and has the "<boot>.<count>" shape', { skip }, async () => {
  assert.equal((await call(null, 'GET', '/api/sync/version')).status, 401);
  const r = await call(alice, 'GET', '/api/sync/version');
  assert.equal(r.status, 200);
  assert.match(r.v, /^[a-z0-9]+\.\d+$/);
  assert.equal(r.cacheControl, 'no-store');
});

test('a real write moves it by exactly one, and only for that person', { skip }, async () => {
  const a0 = await version(alice), b0 = await version(bob);
  const p = await call(alice, 'POST', '/api/sync/push', { space: 'gym', records: [{ kind: 'entry', rid: 'v1', updatedAt: 1000, data: { id: 'v1' } }] });
  assert.equal(p.status, 200);
  await settle();
  const a1 = await version(alice);
  assert.equal(Number(a1.split('.')[1]), Number(a0.split('.')[1]) + 1, 'one write, one step (the apps count their own writes)');
  assert.equal(await version(bob), b0, 'another person is untouched');
});

test('reads and compute-only POSTs do not move it (they used to wipe every cached summary)', { skip }, async () => {
  await call(alice, 'GET', '/api/profile');   // the day's first profile read may store today's activity level (a real change, counted once a day)
  await settle();
  const v0 = await version(alice);
  await call(alice, 'GET', '/api/profile');
  const ns = await call(alice, 'POST', '/api/coach/next-step', { hour: 10, meals: 1, steps: 1234, stepsTarget: 8000 });
  assert.equal(ns.status, 200);
  await call(alice, 'POST', '/api/coach/entry-check', { complete: false, hour: 10 });
  await settle();
  assert.equal(await version(alice), v0);
});

test('a refused write does not move it', { skip }, async () => {
  const v0 = await version(alice);
  const bad = await call(alice, 'POST', '/api/sync/push', { space: 'nope', records: [] });
  assert.equal(bad.status, 400);
  await settle();
  assert.equal(await version(alice), v0);
});

test('every API answer says no-store (a stale browser copy would look like the apps disagree)', { skip }, async () => {
  assert.equal((await call(alice, 'GET', '/api/profile')).cacheControl, 'no-store');
});

test('the read-only list only holds paths that exist as POST routes', () => {
  const fs = require('fs'); const path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const routes = fs.readdirSync(path.join(__dirname, '..', 'routes')).map((f) => fs.readFileSync(path.join(__dirname, '..', 'routes', f), 'utf8')).join('\n');
  for (const p of C.READ_ONLY_POSTS) {
    const m = p.match(/^(\/api\/[^/]+)(\/.+)$/);
    assert.ok(app.includes(`app.use('${m[1]}'`), `${m[1]} is mounted`);
    assert.ok(routes.includes(`router.post('${m[2]}'`), `POST ${p} exists`);
  }
});
