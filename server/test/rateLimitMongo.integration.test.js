// The shared (MongoDB) rate-limit store against a REAL database: two limiter instances (= two server processes) must share one count.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
let mongoose, col, rateLimit, makeMongoStore;

function run(mw, req) {
  return new Promise((resolve) => {
    const headers = {}; let status = 200;
    const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, status(c) { status = c; return this; }, json() { resolve({ status, headers, next: false }); return this; } };
    mw(req, res, () => resolve({ status, headers, next: true }));
  });
}
const mk = (opts = {}) => rateLimit({ windowMs: 60_000, max: 3, keyFn: (r) => r.k, store: (o) => makeMongoStore({ ...o, getCollection: () => col }), ...opts });

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start());
  col = mongoose.connection.collection('ratelimits');
  ({ rateLimit, makeMongoStore } = require('../middleware/rateLimit'));
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await dbHelper.stop(); });

test('two limiter instances share one count, so the limit does not multiply', { skip }, async () => {
  const a = mk(), b = mk();
  const out = [];
  for (let i = 0; i < 6; i++) out.push((await run(i % 2 ? a : b, { k: 'shared' })).next);
  assert.deepEqual(out, [true, true, true, false, false, false]);
});

test('concurrent hits from both instances are counted atomically, with no lost updates', { skip }, async () => {
  const a = mk({ max: 10 }), b = mk({ max: 10 });
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => run(i % 2 ? a : b, { k: 'race' })));
  assert.equal(rs.filter((r) => r.next).length, 10);
  assert.equal(rs.filter((r) => r.status === 429).length, 30);
  assert.equal((await col.findOne({ _id: '60000|race' })).count, 40);
});

test('keys are independent, and headers report the shared remaining count', { skip }, async () => {
  const a = mk(), b = mk();
  assert.equal((await run(a, { k: 'x' })).headers['ratelimit-remaining'], '2');
  assert.equal((await run(b, { k: 'x' })).headers['ratelimit-remaining'], '1');
  assert.equal((await run(b, { k: 'y' })).headers['ratelimit-remaining'], '2');
});

test('a new window starts after the old one ends; blocked responses carry Retry-After', { skip }, async () => {
  let t = 5_000_000;
  const a = mk({ windowMs: 1000, max: 1, now: () => t }), b = mk({ windowMs: 1000, max: 1, now: () => t });
  assert.equal((await run(a, { k: 'w' })).next, true);
  const blocked = await run(b, { k: 'w' });
  assert.equal(blocked.status, 429); assert.ok(Number(blocked.headers['retry-after']) >= 1);
  t += 1001;
  assert.equal((await run(b, { k: 'w' })).next, true);
  assert.equal((await col.findOne({ _id: '1000|w' })).count, 1);
});

test('different windows never share a counter, and long keys are hashed', { skip }, async () => {
  const a = mk({ windowMs: 1000, max: 1 }), b = mk({ windowMs: 2000, max: 1 });
  assert.equal((await run(a, { k: 'same' })).next, true);
  assert.equal((await run(b, { k: 'same' })).next, true);
  const long = 'e'.repeat(500);
  await run(a, { k: long });
  assert.equal(await col.countDocuments({ _id: { $regex: '^1000\\|h:' } }), 1);
});

test('TTL index is created, and a database failure falls back to memory (fail open, still limits)', { skip }, async () => {
  await run(mk(), { k: 'idx' });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok((await col.indexes()).some((i) => i.key.expireAt === 1 && i.expireAfterSeconds === 0));
  let errs = 0;
  const broken = rateLimit({ windowMs: 60_000, max: 2, keyFn: (r) => r.k, store: (o) => makeMongoStore({ ...o, getCollection: () => ({ createIndex: async () => {}, findOneAndUpdate: async () => { throw new Error('db down'); } }), onError: () => { errs++; } }) });
  const out = [];
  for (let i = 0; i < 3; i++) out.push((await run(broken, { k: 'f' })).next);
  assert.deepEqual(out, [true, true, false]);
  assert.equal(errs, 3);
});
