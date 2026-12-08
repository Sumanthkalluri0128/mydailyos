// v88 auth hardening, through the real app and a real MongoDB: age gate, email verification, purpose tokens are not sessions,
// pinned algorithm, sign-out revokes the token, deleted accounts' tokens are dead, admin needs a verified email,
// the backup link (confirm page, POST, single use), sliding renewal, and validation bounds.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret';
process.env.AUTH_LIMITS_SCALE = '100';
process.env.ADMIN_EMAILS = 'boss@test.dev';

let server, base, mongoose, User;
async function call(method, path, { token, body, headers = {}, raw } = {}) {
  const res = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, headers: res.headers, text, ...json, raw };
}
const signup = (email, extra = {}) => call('POST', '/api/auth/signup', { body: { name: 'T', email, password: 'password123', ageConfirmed: true, ...extra } });
const verifyHash = (code) => crypto.createHash('sha256').update(`verify|${code}|${process.env.JWT_SECRET}`).digest('hex');

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  User = require('../models/User');
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('age gate: signing up without confirming 18+ is refused, and the confirmation is stored', { skip }, async () => {
  const r = await call('POST', '/api/auth/signup', { body: { name: 'T', email: 'noage@test.dev', password: 'password123' } });
  assert.equal(r.status, 400); assert.match(r.message, /18 or older/);
  assert.equal((await call('POST', '/api/auth/signup', { body: { name: 'T', email: 'noage@test.dev', password: 'password123', ageConfirmed: 'yes' } })).status, 400, 'only a real true counts');
  const ok = await signup('adult@test.dev');
  assert.equal(ok.status, 201);
  const u = await User.findOne({ email: 'adult@test.dev' });
  assert.ok(u.adultConfirmedAt); assert.equal(u.emailVerified, false); assert.equal(ok.user.emailVerified, false);
});

test('email verification: a wrong code is refused, the right one verifies, and codes expire and lock after 5 tries', { skip }, async () => {
  const a = await signup('verify@test.dev');
  const plant = (code, over = {}) => User.updateOne({ email: 'verify@test.dev' }, { verifyCodeHash: verifyHash(code), verifyExpires: new Date(Date.now() + 600_000), verifyAttempts: 0, ...over });
  await plant('ABCD2345');
  assert.equal((await call('POST', '/api/auth/verify-email', { token: a.token, body: { code: 'WRONG123' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/verify-email', { token: a.token })).status, 400, 'a missing code is a clean 400');
  await plant('ABCD2345', { verifyExpires: new Date(Date.now() - 1000) });
  assert.equal((await call('POST', '/api/auth/verify-email', { token: a.token, body: { code: 'ABCD2345' } })).status, 400, 'expired');
  await plant('ABCD2345', { verifyAttempts: 5 });
  assert.equal((await call('POST', '/api/auth/verify-email', { token: a.token, body: { code: 'ABCD2345' } })).status, 400, 'locked after 5 wrong tries, even with the right code');
  await plant('ABCD2345');
  const ok = await call('POST', '/api/auth/verify-email', { token: a.token, body: { code: 'abcd-2345' } });   // typed lower-case with a dash
  assert.equal(ok.status, 200); assert.equal(ok.emailVerified, true);
  assert.equal((await User.findOne({ email: 'verify@test.dev' })).emailVerified, true);
  assert.equal((await call('GET', '/api/account/me', { token: a.token })).user.emailVerified, true);
});

test('a purpose token (unsubscribe / download / Google hand-over) is never a sign-in', { skip }, async () => {
  const a = await signup('purpose@test.dev'); const id = jwt.decode(a.token).sub;
  const { sign, PURPOSE, downloadToken } = require('../lib/unsubscribe');
  for (const [name, t] of [['unsubscribe', sign(id)], ['download', downloadToken(id)], ['google-exchange', jwt.sign({ sub: id, purpose: 'google-exchange', jti: 'x' }, process.env.JWT_SECRET, { expiresIn: '60s' })]]) {
    assert.equal((await call('GET', '/api/account/me', { token: t })).status, 401, `${name} token must not sign anyone in`);
  }
  assert.equal((await call('GET', '/api/account/me', { token: a.token })).status, 200, 'the real session token still works');
});

test('a token that picks its own algorithm ("none", or another HMAC) is refused', { skip }, async () => {
  const a = await signup('alg@test.dev'); const id = jwt.decode(a.token).sub;
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: id, email: 'alg@test.dev', exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url')}.`;
  assert.equal((await call('GET', '/api/account/me', { token: none })).status, 401);
  const hs512 = jwt.sign({ sub: id, email: 'alg@test.dev' }, process.env.JWT_SECRET, { algorithm: 'HS512', expiresIn: '5m' });
  assert.equal((await call('GET', '/api/account/me', { token: hs512 })).status, 401, 'only HS256 is accepted');
});

test('sign-out revokes that token at once on the server, and only that token', { skip }, async () => {
  const a = await signup('logout@test.dev');
  const second = (await call('POST', '/api/auth/login', { body: { email: 'logout@test.dev', password: 'password123' } })).token;
  assert.notEqual(a.token, second);
  assert.equal((await call('GET', '/api/account/me', { token: a.token })).status, 200);
  assert.equal((await call('POST', '/api/auth/logout', { token: a.token })).status, 200);
  assert.equal((await call('GET', '/api/account/me', { token: a.token })).status, 401, 'a copy of the signed-out token is dead');
  assert.equal((await call('GET', '/api/account/me', { token: second })).status, 200, 'the other device stays signed in');
  assert.equal((await call('POST', '/api/auth/logout')).status, 200, 'signing out with no session is harmless');
});

test('sliding session: a token older than a day is renewed in X-Refreshed-Token, a fresh one is not', { skip }, async () => {
  const a = await signup('renew@test.dev'); const p = jwt.decode(a.token);
  const fresh = await call('GET', '/api/account/me', { token: a.token });
  assert.equal(fresh.headers.get('x-refreshed-token'), null);
  const old = jwt.sign({ sub: p.sub, email: p.email, iat: Math.floor(Date.now() / 1000) - 2 * 86400 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '30d', jwtid: 'old-one' });
  const r = await call('GET', '/api/account/me', { token: old });
  assert.equal(r.status, 200);
  const renewed = r.headers.get('x-refreshed-token');
  assert.ok(renewed, 'a renewed token is handed back');
  assert.equal((await call('GET', '/api/account/me', { token: renewed })).status, 200);
  assert.ok(jwt.decode(renewed).exp - jwt.decode(renewed).iat === 30 * 86400, 'phone tokens renew for 30 days');
});

test('admin rights need a VERIFIED email read from the database, so an address nobody proved cannot be claimed', { skip }, async () => {
  const squatter = await signup('boss@test.dev');                                   // signs up first with the admin\'s address, never verified
  assert.equal((await call('GET', '/api/admin/flags', { token: squatter.token })).status, 403, 'unverified: not an admin');
  await User.updateOne({ email: 'boss@test.dev' }, { emailVerified: true });
  assert.notEqual((await call('GET', '/api/admin/flags', { token: squatter.token })).status, 403, 'once verified it is allowed through');
  const other = await signup('notboss@test.dev'); await User.updateOne({ email: 'notboss@test.dev' }, { emailVerified: true });
  assert.equal((await call('GET', '/api/admin/flags', { token: other.token })).status, 403, 'verified but not listed');
});

test('account deletion: the password is asked again, and the dead account\'s token cannot write anything', { skip }, async () => {
  const a = await signup('gone@test.dev');
  assert.equal((await call('DELETE', '/api/account/me', { token: a.token })).status, 403);
  assert.equal((await call('DELETE', '/api/account/me', { token: a.token, body: { password: 'nope-nope-1' } })).status, 403);
  assert.equal((await call('DELETE', '/api/account/me', { token: a.token, body: { password: 'password123' } })).status, 200);
  const Water = require('../models/WaterLog'); const before = await Water.countDocuments();
  assert.equal((await call('POST', '/api/water', { token: a.token, body: { amountMl: 250 } })).status, 401);
  assert.equal(await Water.countDocuments(), before, 'no orphan row was written for the deleted account');
});

test('backup link: GET only shows a confirm page, POST sends the data once, then the link is dead', { skip }, async () => {
  const a = await signup('backup@test.dev'); const id = jwt.decode(a.token).sub;
  const { downloadToken } = require('../lib/unsubscribe');
  const t = downloadToken(id);
  const got = await call('GET', `/api/email/backup-download?token=${encodeURIComponent(t)}`);
  assert.equal(got.status, 200); assert.match(got.headers.get('content-type'), /html/);
  assert.doesNotMatch(got.text, /exportedAt|backup@test\.dev/, 'a scanner that opens the link gets no health data');
  assert.match(got.text, /<form[^>]+method="POST"/i);
  const post = await fetch(`${base}/api/email/backup-download?token=${encodeURIComponent(t)}&format=json`, { method: 'POST' });
  assert.equal(post.status, 200); assert.match(post.headers.get('content-disposition'), /attachment/);
  assert.match(await post.text(), /exportedAt/);
  const again = await fetch(`${base}/api/email/backup-download?token=${encodeURIComponent(t)}&format=json`, { method: 'POST' });
  assert.equal(again.status, 410, 'single use');
  assert.equal((await call('GET', `/api/email/backup-download?token=${encodeURIComponent(jwt.sign({ sub: id, purpose: 'x' }, process.env.JWT_SECRET))}`)).status, 410, 'wrong kind of token');
  assert.equal((await call('GET', '/api/email/backup-download?token=garbage')).status, 410);
});

test('profile validation: absurd ages, heights and weights, and a 500 kcal manual target, are refused', { skip }, async () => {
  const a = await signup('bounds@test.dev');
  for (const body of [{ age: 1 }, { age: 5 }, { age: 200 }, { currentWeightKg: 1 }, { currentWeightKg: 5 }, { heightCm: 30 }, { goals: { calorieMode: 'manual', calorieTarget: 500 } }]) {
    assert.equal((await call('PATCH', '/api/profile', { token: a.token, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('PATCH', '/api/profile', { token: a.token, body: { age: 30, currentWeightKg: 70, heightCm: 170 } })).status, 200);
  assert.equal((await call('POST', '/api/weight', { token: a.token, body: { weightKg: 1 } })).status, 400);
});
