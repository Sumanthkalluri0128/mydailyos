// Old sign-ins must die when the password changes or is reset; a fresh token must keep working.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../lib/sessionGuard');
let jwt = null; try { jwt = require('jsonwebtoken'); } catch { /* skipped below */ }

const T0 = Date.parse('2026-12-01T10:00:00Z');
const sec = (ms) => Math.floor(ms / 1000);

test('staleToken: earlier than the change = dead; same second or later = fine; never changed = fine', () => {
  assert.equal(G.staleToken(sec(T0) - 1, T0), true);
  assert.equal(G.staleToken(sec(T0), T0 + 700), false, 'the fresh token handed back in the same second stays valid');
  assert.equal(G.staleToken(sec(T0) + 5, T0), false);
  assert.equal(G.staleToken(sec(T0) - 999, null), false);
  assert.equal(G.staleToken(undefined, T0), true, 'a token with no issue time cannot be shown newer than the change');
});

test('changedAtOf: one read, then the cache; forget() makes a change take effect at once', async () => {
  G.forget();
  let reads = 0; let value = null;
  const load = async () => { reads += 1; return value; };
  assert.equal(await G.changedAtOf('u1', load, T0), null);
  assert.equal(await G.changedAtOf('u1', load, T0 + 1000), null);
  assert.equal(reads, 1, 'second call is answered from the cache');
  value = new Date(T0 + 2000);
  assert.equal(await G.changedAtOf('u1', load, T0 + 2000), null, 'cached "never changed" still served inside the TTL');
  G.forget('u1');
  assert.equal(await G.changedAtOf('u1', load, T0 + 2500), T0 + 2000);
  assert.equal(G.peek('u1', T0 + 2500 + G.TTL_MS + 1), undefined, 'the cache expires');
});

test('changedAtOf: when the database cannot say, nothing is cached and the answer is undefined', async () => {
  G.forget();
  assert.equal(await G.changedAtOf('u2', async () => undefined, T0), undefined);
  assert.equal(G.peek('u2', T0), undefined);
});

function run(headers) {
  delete require.cache[require.resolve('../middleware/auth')];
  const { requireAuth } = require('../middleware/auth');
  return new Promise((resolve) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; resolve({ code: this.code, body: b, passed: false }); return this; }, cookie() {} };
    requireAuth({ headers, method: 'GET', app: { locals: {} } }, res, () => resolve({ code: 200, passed: true }));
  });
}

test('requireAuth: a token issued before the password change is rejected; one issued after works', { skip: !jwt }, async () => {
  process.env.JWT_SECRET = 'guard-secret';
  const loader = require('../lib/sessionGuard');
  const origReady = loader.dbReady; const origLoad = loader.loadFromDb;
  let changedAt = null;
  loader.dbReady = () => true; loader.loadFromDb = async () => changedAt;
  try {
    G.forget();
    const now = Math.floor(Date.now() / 1000);
    const oldTok = jwt.sign({ sub: 'u9', email: 'a@x.dev', iat: now - 3600 }, 'guard-secret', { expiresIn: '30d' });
    assert.equal((await run({ authorization: `Bearer ${oldTok}` })).passed, true, 'before any change: fine');
    // password reset / change happens now
    changedAt = new Date(); G.forget('u9');
    const r = await run({ authorization: `Bearer ${oldTok}` });
    assert.equal(r.code, 401); assert.equal(r.body.message, 'Invalid or expired session');
    const fresh = jwt.sign({ sub: 'u9', email: 'a@x.dev' }, 'guard-secret', { expiresIn: '30d' });   // iat = now (same second as the change is allowed)
    assert.equal((await run({ authorization: `Bearer ${fresh}` })).passed, true, 'the token handed back by change-password keeps this device signed in');
    assert.equal((await run({ authorization: `Bearer ${oldTok}` })).code, 401, 'still dead from the cache');
  } finally { loader.dbReady = origReady; loader.loadFromDb = origLoad; G.forget(); }
});
