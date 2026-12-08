// "Set a password" for accounts made with Google: they have no password, and deleting an account asks for one.
// Real app + real MongoDB. The emailed code is planted by hash, the same way the verification tests do it.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose, User, tokens, hashCode;
async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, ...json };
}
async function googleUser(email, over = {}) {
  const u = await User.create({ name: 'G', email, emailVerified: true, adultConfirmedAt: new Date(), googleId: `g-${email}`, passwordIsPlaceholder: true,
    passwordHash: await require('bcryptjs').hash(crypto.randomBytes(24).toString('hex'), 4), ...over });
  return { u, token: tokens.signSession(u) };
}
// Tokens carry whole-second issue times and a token issued in the same second as a password change is deliberately still accepted,
// so tests that expect the OLD token to die wait for the next second first.
const nextSecond = () => new Promise((r) => setTimeout(r, 1100));
const plant = (email, code, over = {}) => User.updateOne({ email }, { resetCodeHash: hashCode(code), resetExpires: new Date(Date.now() + 600_000), resetAttempts: 0, ...over });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  User = require('../models/User'); tokens = require('../lib/tokens'); ({ hashCode } = require('../lib/resetCode'));
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

test('/me tells the app whether the account has a password and whether Google is linked', { skip }, async () => {
  const pw = await call('POST', '/api/auth/signup', { body: { name: 'P', email: 'pw@test.dev', password: 'password123', ageConfirmed: true } });
  const me = (await call('GET', '/api/account/me', { token: pw.token })).user;
  assert.equal(me.hasPassword, true); assert.equal(me.googleLinked, false);
  assert.equal(me.googleId, undefined, 'the Google id itself is never sent');
  const { token } = await googleUser('g1@test.dev');
  const g = (await call('GET', '/api/account/me', { token })).user;
  assert.equal(g.hasPassword, false); assert.equal(g.googleLinked, true); assert.equal(g.passwordIsPlaceholder, undefined);
});

test('a password account cannot use the Google set-password path', { skip }, async () => {
  const pw = await call('POST', '/api/auth/signup', { body: { name: 'P', email: 'pw2@test.dev', password: 'password123', ageConfirmed: true } });
  const r = await call('POST', '/api/account/set-password/request', { token: pw.token });
  assert.equal(r.status, 400); assert.equal(r.code, 'NOT_A_GOOGLE_ACCOUNT');
  const s = await call('POST', '/api/account/set-password', { token: pw.token, body: { code: 'ABCD2345', newPassword: 'newpassword1' } });
  assert.equal(s.status, 400); assert.equal(s.code, 'NOT_A_GOOGLE_ACCOUNT');
});

test('before a password exists: delete and change-password say so with a stable code, and nothing is deleted', { skip }, async () => {
  const { u, token } = await googleUser('g2@test.dev');
  const d = await call('DELETE', '/api/account/me', { token, body: { password: 'anything-at-all' } });
  assert.equal(d.status, 403); assert.equal(d.code, 'PASSWORD_NOT_SET'); assert.match(d.message, /Set a password/);
  assert.ok(await User.findById(u._id), 'the account is still there');
  const c = await call('POST', '/api/account/change-password', { token, body: { currentPassword: 'x', newPassword: 'newpassword1' } });
  assert.equal(c.status, 400); assert.equal(c.code, 'PASSWORD_NOT_SET');
});

test('set a password: wrong code, short password, expiry and the 5-try lock are all refused', { skip }, async () => {
  const { token } = await googleUser('g3@test.dev');
  assert.equal((await call('POST', '/api/account/set-password/request', { token })).status, 200);
  assert.ok((await User.findOne({ email: 'g3@test.dev' }).select('+resetCodeHash')).resetCodeHash, 'a code was stored (hashed)');
  await plant('g3@test.dev', 'ABCD2345');
  const bad = await call('POST', '/api/account/set-password', { token, body: { code: 'WRONG123', newPassword: 'newpassword1' } });
  assert.equal(bad.status, 400); assert.equal(bad.code, 'CODE_INVALID');
  assert.equal((await call('POST', '/api/account/set-password', { token, body: { code: 'ABCD2345', newPassword: 'short' } })).code, 'PASSWORD_TOO_SHORT');
  assert.equal((await call('POST', '/api/account/set-password', { token })).status, 400, 'a missing code is a clean 400');
  await plant('g3@test.dev', 'ABCD2345', { resetExpires: new Date(Date.now() - 1000) });
  assert.equal((await call('POST', '/api/account/set-password', { token, body: { code: 'ABCD2345', newPassword: 'newpassword1' } })).code, 'CODE_INVALID', 'expired');
  await plant('g3@test.dev', 'ABCD2345', { resetAttempts: 5 });
  assert.equal((await call('POST', '/api/account/set-password', { token, body: { code: 'ABCD2345', newPassword: 'newpassword1' } })).code, 'CODE_INVALID', 'locked, even with the right code');
  assert.equal((await User.findOne({ email: 'g3@test.dev' })).passwordIsPlaceholder, true, 'still no password after every refusal');
});

test('the full path: set a password, old sessions die, the new one works, sign in with it, then delete the account with it', { skip }, async () => {
  const { u, token } = await googleUser('g4@test.dev');
  await call('POST', '/api/account/set-password/request', { token });
  await plant('g4@test.dev', 'KLMN6789');
  await nextSecond();
  const ok = await call('POST', '/api/account/set-password', { token, body: { code: 'klmn-6789', newPassword: 'my-new-password' } });
  assert.equal(ok.status, 200); assert.ok(ok.token);
  const after = await User.findById(u._id).select('+resetCodeHash');
  assert.equal(after.passwordIsPlaceholder, false); assert.equal(after.resetCodeHash, null, 'the code is single use');
  assert.equal((await call('GET', '/api/account/me', { token })).status, 401, 'the session that existed before is signed out');
  const me = (await call('GET', '/api/account/me', { token: ok.token })).user;
  assert.equal(me.hasPassword, true); assert.equal(me.googleLinked, true);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'g4@test.dev', password: 'my-new-password' } })).status, 200);
  assert.equal((await call('POST', '/api/account/set-password', { token: ok.token, body: { code: 'KLMN6789', newPassword: 'another-password' } })).code, 'CODE_INVALID', 'the code cannot be replayed');
  const wrong = await call('DELETE', '/api/account/me', { token: ok.token, body: { password: 'nope-nope-nope' } });
  assert.equal(wrong.status, 403); assert.equal(wrong.code, 'PASSWORD_REQUIRED');
  assert.equal((await call('DELETE', '/api/account/me', { token: ok.token, body: { password: 'my-new-password' } })).status, 200);
  assert.equal(await User.findById(u._id), null);
});

test('an older Google account (made before the flag existed) can set a password too', { skip }, async () => {
  const { token } = await googleUser('g5@test.dev', { passwordIsPlaceholder: undefined });
  const me = (await call('GET', '/api/account/me', { token })).user;
  assert.equal(me.hasPassword, true, 'we cannot know, so it is not claimed to lack one'); assert.equal(me.googleLinked, true, 'which is why the app offers Set a password to every Google-linked account');
  assert.equal((await call('POST', '/api/account/set-password/request', { token })).status, 200);
  await plant('g5@test.dev', 'PQRS2345');
  assert.equal((await call('POST', '/api/account/set-password', { token, body: { code: 'PQRS2345', newPassword: 'legacy-new-pass' } })).status, 200);
});

test('Forgot password also clears the placeholder flag, and asking for codes is rate limited', { skip }, async () => {
  const { u } = await googleUser('g6@test.dev');
  await User.updateOne({ _id: u._id }, { resetCodeHash: hashCode('ZZZZ2222'), resetExpires: new Date(Date.now() + 600_000), resetAttempts: 0 });
  assert.equal((await call('POST', '/api/auth/reset', { body: { email: 'g6@test.dev', code: 'ZZZZ2222', newPassword: 'via-forgot-flow' } })).status, 200);
  assert.equal((await User.findById(u._id)).passwordIsPlaceholder, false);
  const { token } = await googleUser('g7@test.dev');
  const codes = []; for (let i = 0; i < 4; i++) codes.push((await call('POST', '/api/account/set-password/request', { token })).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('change-password: the old token is signed out and the token in the answer is the one to keep (apps must store it)', { skip }, async () => {
  const s = await call('POST', '/api/auth/signup', { body: { name: 'C', email: 'chg@test.dev', password: 'password123', ageConfirmed: true } });
  await nextSecond();
  const r = await call('POST', '/api/account/change-password', { token: s.token, body: { currentPassword: 'password123', newPassword: 'password456' } });
  assert.equal(r.status, 200); assert.ok(r.token);
  assert.equal((await call('GET', '/api/account/me', { token: s.token })).status, 401);
  assert.equal((await call('GET', '/api/account/me', { token: r.token })).status, 200);
  const wrong = await call('POST', '/api/account/change-password', { token: r.token, body: { currentPassword: 'nope-nope', newPassword: 'password789' } });
  assert.equal(wrong.code, 'CURRENT_PASSWORD_WRONG');
});
