const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../lib/activePlan');
const { plannedDayEstimate } = require('../lib/energy');

const mine = { id: 'p1', name: 'Mine', days: [{ dow: 1, title: 'Legs', items: [{ id: 'leg-press', name: 'Leg Press', cat: 'Legs', unit: 'reps', sets: 3, reps: '10' }] }] };

test('resolver: own plan, Classic, automatic and a deleted own plan', () => {
  assert.equal(A.activePlan({ source: 'custom:p1', plans: [mine] }).planSource, 'custom:p1');
  assert.equal(A.activePlan({ source: 'classic' }).planSource, 'classic');
  assert.equal(A.activePlan({ source: 'auto' }).planSource, 'classic');
  const gone = A.activePlan({ source: 'custom:p1', plans: [] });
  assert.deepEqual([gone.planSource, gone.lost], ['classic', true]);
});

test('planner items and their minutes come from the active plan only', () => {
  const items = A.datedItems({ plan: A.activePlan({ source: 'custom:p1', plans: [mine] }), today: '2026-12-21', plannedDayEstimate }); // a Monday
  assert.deepEqual(items.map((i) => i.date), ['2026-12-21', '2026-12-28']);
  assert.equal(items[0].minutes, A.estimateDay(A.activePlan({ source: 'custom:p1', plans: [mine] }).days[0], 0, plannedDayEstimate).totalMin);
});
