const test = require('node:test');
const assert = require('node:assert/strict');
const { ALIASES, canonicalLiftId, idsFor } = require('../lib/liftIds');
const { summarize } = require('../lib/liftSummary');

test('the same exercise gets the same id whichever app named it', () => {
  assert.equal(canonicalLiftId('machine-chest-press'), 'chest-press-machine');
  assert.equal(canonicalLiftId('chest-press-machine'), 'chest-press-machine');
  assert.equal(canonicalLiftId('romanian-deadlift'), 'rdl');
  assert.equal(canonicalLiftId('seated-db-shoulder-press'), 'seated-db-press');
  assert.equal(canonicalLiftId('overhead-triceps-extension'), 'overhead-triceps-ext');
  assert.equal(canonicalLiftId('incline-pushup--wall-push-up'), 'wall-pushup'); // a swapped alternative on the web
});

test('unknown ids and odd input pass through untouched', () => {
  assert.equal(canonicalLiftId('my-custom-lift'), 'my-custom-lift');
  assert.equal(canonicalLiftId(''), '');
  assert.equal(canonicalLiftId(null), '');
  assert.equal(canonicalLiftId('constructor'), 'constructor'); // not an inherited object key
});

test('the table never chains and never maps an id to itself', () => {
  for (const [from, to] of Object.entries(ALIASES)) {
    assert.notEqual(from, to);
    assert.equal(canonicalLiftId(to), to, `${from} -> ${to} must be a final id`);
  }
});

test('idsFor returns the canonical id and every alias, from either side', () => {
  assert.deepEqual(new Set(idsFor('machine-chest-press')), new Set(['chest-press-machine', 'machine-chest-press']));
  assert.deepEqual(idsFor('chest-press-machine').sort(), idsFor('machine-chest-press').sort());
  assert.deepEqual(idsFor('nope'), ['nope']);
});

test('old rows from both apps merge into one history line', () => {
  const set = (reps, w) => [{ reps, weightKg: w, totalKg: w }];
  const rows = [
    { exerciseId: 'machine-chest-press', name: 'Machine Chest Press', mode: 'total', date: '2026-11-01', sets: set(10, 40), volumeKg: 400 },
    { exerciseId: 'chest-press-machine', name: 'Machine Chest Press', mode: 'total', date: '2026-11-08', sets: set(10, 45), volumeKg: 450 },
  ].map((r) => ({ ...r, exerciseId: canonicalLiftId(r.exerciseId) }));
  const out = summarize(rows);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'chest-press-machine');
});
