// Boot-time work runs only when something changed; /api/progress/day is cached per person; recurring tasks are only generated for dates that can need them.
// Pure tests (fake store / models / req / res): no database needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const boot = require('../lib/bootSeed');
const { cacheGet, bump, _clear } = require('../lib/userCache');

const memStore = (init = {}) => { const m = { ...init }; return { m, get: async (id) => m[id] ?? null, set: async (id, fp) => { m[id] = fp; } }; };
const fakeModel = (name, idx, calls) => ({ modelName: name, collection: { name: name.toLowerCase() + 's' }, schema: { indexes: () => idx }, createIndexes: async () => { calls.push(name); } });
const setup = (over = {}) => {
  const calls = { idx: [], foods: 0, acts: 0 };
  const models = [fakeModel('A', [[{ userId: 1, clientId: 1 }, { unique: true }]], calls.idx), fakeModel('B', [], calls.idx)];
  const args = { store: memStore(), models, seedFoods: async () => { calls.foods += 1; return { added: 5 }; }, seedActivities: async () => { calls.acts += 1; return { added: 2 }; },
    foodRows: () => [{ name: 'Rice' }], activityRows: () => [{ name: 'Run' }], env: {}, ...over };
  return { calls, args };
};

test('first boot runs everything and writes the markers', async () => {
  const { calls, args } = setup();
  const r = await boot.runBootWork(args);
  assert.deepEqual(r, { foods: 'ran', activities: 'ran', indexes: 'ran' });
  assert.equal(calls.foods, 1); assert.equal(calls.acts, 1); assert.deepEqual(calls.idx.sort(), ['A', 'B']);
  assert.deepEqual(Object.keys(args.store.m).sort(), ['activities', 'foods', 'indexes']);
});

test('second boot with the same catalogue and indexes does no bulk work at all', async () => {
  const first = setup();
  await boot.runBootWork(first.args);
  const second = setup({ store: first.args.store });
  const r = await boot.runBootWork(second.args);
  assert.deepEqual(r, { foods: 'skipped', activities: 'skipped', indexes: 'skipped' });
  assert.equal(second.calls.foods + second.calls.acts + second.calls.idx.length, 0);
});

test('a changed catalogue / index definition re-runs only that job; nothing is dropped', async () => {
  const first = setup();
  await boot.runBootWork(first.args);
  const second = setup({ store: first.args.store, foodRows: () => [{ name: 'Rice' }, { name: 'Dal' }] });
  second.args.models[1] = fakeModel('B', [[{ clientId: 1 }, { unique: true, sparse: true }]], second.calls.idx);   // a new idempotency index
  const r = await boot.runBootWork(second.args);
  assert.deepEqual(r, { foods: 'ran', activities: 'skipped', indexes: 'ran' });
});

test('SEED_FOODS / SEED_ACTIVITIES = false still switch seeding off; BOOT_FORCE re-runs despite markers', async () => {
  const off = setup({ env: { SEED_FOODS: 'false', SEED_ACTIVITIES: 'false' } });
  assert.deepEqual(await boot.runBootWork(off.args), { foods: 'off', activities: 'off', indexes: 'ran' });
  assert.equal(off.calls.foods + off.calls.acts, 0);
  assert.equal(off.args.store.m.foods, undefined);   // nothing marked as done that was not done
  const a = setup(); await boot.runBootWork(a.args);
  const forced = setup({ store: a.args.store, env: { BOOT_FORCE: 'true' } });
  assert.deepEqual(await boot.runBootWork(forced.args), { foods: 'ran', activities: 'ran', indexes: 'ran' });
});

test('a failed job leaves no marker (so it runs again) and does not stop the others', async () => {
  const bad = setup({ seedFoods: async () => { throw new Error('boom'); } });
  const warns = []; bad.args.warn = (m) => warns.push(m);
  const r = await boot.runBootWork(bad.args);
  assert.equal(r.foods, 'failed'); assert.equal(r.activities, 'ran'); assert.equal(bad.args.store.m.foods, undefined);
  assert.match(warns[0], /Food seed warning: boom/);
});

test('an unreadable marker means "do the work", never "skip"', async () => {
  const s = setup({ store: { get: async () => { throw new Error('db'); }, set: async () => {} } });
  assert.equal((await boot.runBootWork(s.args)).foods, 'ran');
});

test('index fingerprint ignores index order but sees a changed option', () => {
  const c = [];
  const a = [fakeModel('A', [[{ x: 1 }, {}], [{ y: 1 }, { unique: true }]], c)];
  const b = [fakeModel('A', [[{ y: 1 }, { unique: true }], [{ x: 1 }, {}]], c)];
  const d = [fakeModel('A', [[{ y: 1 }, {}], [{ x: 1 }, {}]], c)];
  assert.equal(boot.indexFingerprint(a), boot.indexFingerprint(b));
  assert.notEqual(boot.indexFingerprint(a), boot.indexFingerprint(d));
});

test('marker store reads/writes one native collection', async () => {
  const docs = {};
  const db = { collection: (n) => { assert.equal(n, 'boot_markers'); return { findOne: async ({ _id }) => docs[_id] || null, updateOne: async ({ _id }, { $set }) => { docs[_id] = { _id, ...$set }; } }; } };
  const st = boot.markerStore(db);
  assert.equal(await st.get('foods'), null);
  await st.set('foods', 'abc'); assert.equal(await st.get('foods'), 'abc');
});

// ---- /api/progress/day cache (the same cacheGet the route uses, 60 s window, bumped by any write)
const run = (mw, url, uid = 'u1') => new Promise((resolve) => {
  const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; return this; }, on() {}, json(b) { resolve({ body: b, cache: this.headers['X-Cache'] }); return this; } };
  mw({ method: 'GET', originalUrl: url, user: { id: uid } }, res, () => res.json({ n: ++run.n }));
});
run.n = 0;

test('/day answers repeat reads from the cache until the person writes something', async () => {
  _clear(); run.n = 0;
  const mw = cacheGet({ ttl: 60_000 });
  const a = await run(mw, '/api/progress/day?date=2026-01-01&include=profile');
  const b = await run(mw, '/api/progress/day?date=2026-01-01&include=profile');
  assert.equal(a.cache, 'miss'); assert.equal(b.cache, 'hit'); assert.deepEqual(a.body, b.body);
  bump('u1');
  const c = await run(mw, '/api/progress/day?date=2026-01-01&include=profile');
  assert.equal(c.cache, 'miss'); assert.notDeepEqual(c.body, a.body);
  const other = await run(mw, '/api/progress/day?date=2026-01-01&include=profile', 'u2');
  assert.equal(other.cache, 'miss');   // never shared across people
});

test('/day cache expires after its short window', async () => {
  _clear(); run.n = 0;
  let t = 1_000_000; const mw = cacheGet({ ttl: 60_000, now: () => t });
  await run(mw, '/api/progress/day?date=d');
  t += 59_000; assert.equal((await run(mw, '/api/progress/day?date=d')).cache, 'hit');
  t += 2_000;  assert.equal((await run(mw, '/api/progress/day?date=d')).cache, 'miss');
});

// ---- recurring tasks are only generated for dates that can need them
test('needsMaterializing: only today ±1 and up to 400 days ahead', () => {
  const real = Module._load;
  Module._load = function (req, ...r) { return /models\/Task$/.test(req) ? {} : real.call(this, req, ...r); };
  let ts;
  try { ts = require('../lib/taskSeries'); } finally { Module._load = real; }
  const { addDays } = require('../lib/dates');
  const today = '2026-06-15';
  assert.equal(ts.needsMaterializing(addDays(today, -2), today), false);
  assert.equal(ts.needsMaterializing(addDays(today, -1), today), true);
  assert.equal(ts.needsMaterializing(today, today), true);
  assert.equal(ts.needsMaterializing(addDays(today, 400), today), true);
  assert.equal(ts.needsMaterializing(addDays(today, 401), today), false);
});
