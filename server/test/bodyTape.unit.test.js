// The shared body-tape module (lib/bodyTape.js, generated from packages/shared/src/bodyTape.js): types, ranges, mapping, body fat, migration plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../lib/bodyTape');
const { navyBodyFat } = require('../lib/bodyFat');
const HealthLog = require('../models/HealthLog');

test('every tape type and bodyFat is a HealthLog type, with exactly one range each', () => {
  for (const t of T.BODY_TYPES) assert.ok(HealthLog.TYPES.includes(t), `${t} is a HealthLog type`);
  for (const t of T.BODY_TYPES) assert.equal(T.RANGES[t].length, 2);
  assert.equal(new Set(T.BODY_TYPES).size, T.BODY_TYPES.length);
});

test('all 11 Gym log sites map to a type, and back', () => {
  const sites = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'bicepL', 'bicepR', 'forearm', 'thighL', 'thighR', 'calf'];
  for (const s of sites) { assert.ok(T.GYM_TO_TYPE[s], s); assert.equal(T.TYPE_TO_GYM[T.GYM_TO_TYPE[s]], s); }
  assert.deepEqual(T.FORM_TYPES.map((t) => T.TYPE_TO_GYM[t]), sites, 'the form keeps the Gym log order');
  assert.equal(T.GYM_TO_TYPE.bicepL, 'armL');
  assert.equal(T.GYM_TO_TYPE.thighR, 'thighR');
});

test('parseTape: one range for everyone; commas work; blank is no value', () => {
  assert.deepEqual(T.parseTape('waist', '89,5'), { ok: true, value: 89.5 });
  assert.deepEqual(T.parseTape('waist', ' '), { ok: true, value: null });
  assert.equal(T.parseTape('waist', '25').ok, false, 'the Gym log used to accept 5 to 300; the shared range is tighter');
  assert.equal(T.parseTape('neck', '8').ok, false);
  assert.equal(T.parseTape('bodyFat', '71').ok, false);
  assert.equal(T.parseTape('bodyFat', '2').ok, true);
  assert.match(T.parseTape('calf', 'abc').message, /calf/);
});

test('buildTapeWrites makes one write per filled field and refuses a bad field', () => {
  const r = T.buildTapeWrites({ waist: '89', neck: '', armL: '33' }, { date: '2026-12-17', nowMs: Date.parse('2026-12-17T10:00:00Z') });
  assert.equal(r.ok, true);
  assert.deepEqual(r.writes.map((w) => [w.type, w.value]), [['waist', 89], ['armL', 33]]);
  assert.equal(r.writes[0].measuredAt, '2026-12-17T10:00:00.000Z');
  assert.equal(T.buildTapeWrites({ waist: '1' }, { date: '2026-12-17' }).ok, false);
  assert.equal(T.buildTapeWrites({}, { date: '2026-12-17' }).ok, false);
});

test('one body-fat formula: the server copy and the shared one are the same function', () => {
  assert.equal(navyBodyFat, T.navyBodyFat);
  assert.equal(T.navyBodyFat({ sex: 'male', heightCm: 173, waistCm: 89, neckCm: 37 }), 21);
  assert.equal(T.navyBodyFat({ sex: undefined, heightCm: 173, waistCm: 89, neckCm: 37 }), 21, 'sex not set counts as male, as the server always did');
  assert.ok(T.navyBodyFat({ sex: 'female', heightCm: 165, waistCm: 80, neckCm: 32, hipCm: 100 }) > 0);
  assert.equal(T.navyBodyFat({ sex: 'female', heightCm: 165, waistCm: 80, neckCm: 32 }), null, 'a woman needs hips');
});

test('bodyFatFrom: logged wins unless the tape is newer; no data gives null', () => {
  const tape = { waist: { value: 89, date: '2026-12-10' }, neck: { value: 37, date: '2026-12-10' } };
  const est = T.navyBodyFat({ sex: 'male', heightCm: 173, waistCm: 89, neckCm: 37 });
  assert.deepEqual(T.bodyFatFrom({ sex: 'male', heightCm: 173, latest: { ...tape, bodyFat: { value: 18.4, date: '2026-12-10' } } }), { pct: 18.4, source: 'logged', date: '2026-12-10' });
  assert.deepEqual(T.bodyFatFrom({ sex: 'male', heightCm: 173, latest: { ...tape, bodyFat: { value: 18.4, date: '2026-12-01' } } }), { pct: est, source: 'tape', date: '2026-12-10' });
  assert.equal(T.bodyFatFrom({ sex: 'male', heightCm: 173, latest: { bodyFat: { value: 18.4, date: '2026-12-01' } } }).source, 'logged', 'no tape: the logged value');
  assert.equal(T.bodyFatFrom({ sex: 'male', heightCm: 173, latest: {} }), null);
});

test('buildTapeView and overlayTape: the shared store decides; local values are ignored once migrated; nothing hides before that', () => {
  const view = T.buildTapeView([
    { type: 'waist', date: '2026-12-10', value: 89, createdAt: '2026-12-10T08:00:00Z' },
    { type: 'waist', date: '2026-12-10', value: 88, createdAt: '2026-12-10T09:00:00Z' },   // the newest of two rows for the day wins
    { type: 'armL', date: '2026-12-10', value: 33, createdAt: '2026-12-10T09:00:00Z' },
    { type: 'bodyFat', date: '2026-12-11', value: 18, createdAt: '2026-12-11T09:00:00Z' },
    { type: 'waist', date: '2026-12-12', value: 5, createdAt: '2026-12-12T09:00:00Z' },   // out of range: ignored
  ]);
  assert.deepEqual(view.byDate['2026-12-10'].sites, { waist: 88, bicepL: 33 });
  assert.equal(view.byDate['2026-12-12'], undefined);
  assert.deepEqual(view.latest.waist, { value: 88, date: '2026-12-10' });
  const local = [{ id: 'b1', date: '2026-12-10', at: 1, sites: { waist: 95, calf: 40 }, weightKg: 77 }];
  const after = T.overlayTape(local, view, false);
  assert.deepEqual(after.find((b) => b.date === '2026-12-10').sites, { waist: 88, bicepL: 33 }, 'local 95 and calf are ignored after the migration');
  assert.equal(after.find((b) => b.date === '2026-12-11').fromMain, true);
  const before = T.overlayTape(local, view, true);
  assert.deepEqual(before.find((b) => b.date === '2026-12-10').sites, { waist: 88, calf: 40, bicepL: 33 }, 'before the migration the local calf still shows');
});

test('planTapeMigration is deterministic, maps sites, and skips what is out of range without losing it', () => {
  const recs = [{ id: 'b1', date: '2026-12-01', at: Date.parse('2026-12-01T07:00:00Z'), sites: { waist: 90, bicepL: 33, thighR: 3, mystery: 5 }, bodyFat: 19 }];
  const a = T.planTapeMigration(recs), b = T.planTapeMigration(recs);
  assert.deepEqual(a, b);
  assert.deepEqual(a.writes.map((w) => [w.type, w.value, w.clientId, w.onlyIfMissing]), [
    ['waist', 90, 'gymtape:b1:waist', true], ['armL', 33, 'gymtape:b1:armL', true], ['bodyFat', 19, 'gymtape:b1:bodyFat', true]]);
  assert.deepEqual(a.skipped.map((s) => [s.key, s.reason]), [['thighR', 'out of range'], ['mystery', 'unknown site']]);
});

test('runTapeMigration counts, stops when offline, and a second run adds nothing', async () => {
  const recs = [{ id: 'b1', date: '2026-12-01', at: 1, sites: { waist: 90, neck: 37 } }, { id: 'b2', date: '2026-12-02', at: 2, sites: { waist: 89 } }];
  const db = new Map();
  const post = async (w) => { const k = `${w.type}|${w.date}`; if (db.has(k)) return { kept: 'existing', differs: db.get(k) !== w.value }; db.set(k, w.value); return { created: true }; };
  const r1 = await T.runTapeMigration({ records: recs, post });
  assert.deepEqual([r1.moved, r1.existed, r1.complete, db.size], [3, 0, true, 3]);
  const r2 = await T.runTapeMigration({ records: recs, post });
  assert.deepEqual([r2.moved, r2.existed, r2.complete, db.size], [0, 3, true, 3], 'second run: nothing new');
  db.set('waist|2026-12-02', 80);
  const r3 = await T.runTapeMigration({ records: recs, post });
  assert.equal(r3.differs, 1, 'a different value already in the shared store is kept and counted');
  const offline = await T.runTapeMigration({ records: recs, post: async () => { throw new Error('network'); } });
  assert.deepEqual([offline.complete, offline.failed], [false, 1], 'stops at the first network failure so it can be retried');
  const refused = await T.runTapeMigration({ records: recs, post: async () => { const e = new Error('bad'); e.status = 400; throw e; } });
  assert.deepEqual([refused.complete, refused.rejected], [true, 3]);
});
