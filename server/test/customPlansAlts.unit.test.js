'use strict';
// The alternatives a person chose for an exercise survive the server (same rules as the web's cleanAlts) and reach the phone in the phone's ids.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/customPlans');

const plan = (alts) => [{ id: 'p1', name: 'X', days: [{ dow: 1, items: [{ id: 'bench', name: 'Bench', cat: 'chest', unit: 'reps', sets: 4, reps: '6-8', alts }, { id: 'row', name: 'Row', sets: 3, reps: '10' }] }] }];

test('chosen alternatives are kept: max 6, no duplicates, never the exercise itself, nothing stored when there are none', () => {
  const items = C.cleanPlans(plan([{ id: 'db-press', name: 'DB press' }, { id: 'db-press', name: 'dup' }, { id: 'bench', name: 'me' }, { id: '', name: 'x' }, { name: 'no id' }]))[0].days[0].items;
  assert.deepStrictEqual(items[0].alts, [{ id: 'db-press', name: 'DB press' }]);
  assert.strictEqual('alts' in items[1], false);
  const many = C.cleanPlans(plan(Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, name: `X${i}` }))))[0].days[0].items[0].alts;
  assert.strictEqual(many.length, 6);
  assert.strictEqual('alts' in C.cleanPlans(plan(undefined))[0].days[0].items[0], false);
});

test('the phone copy carries the alternatives', () => {
  const out = C.forPhone(C.cleanPlans(plan([{ id: 'db-press', name: 'DB press' }])))[0].days[0].items[0];
  assert.strictEqual(out.alts.length, 1); assert.strictEqual(out.alts[0].name, 'DB press');
});
