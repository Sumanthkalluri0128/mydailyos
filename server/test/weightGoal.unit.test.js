// One stored goal weight and pace: the plan view, the migration rules and the side effects. No database.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../lib/weightGoal');

const apply = (p, u) => {
  const out = JSON.parse(JSON.stringify(p));
  const put = (path, v) => { const [a, b] = path.split('.'); if (v === undefined) delete (out[a] || {})[b]; else (out[a] ||= {})[b] = v; };
  for (const k of Object.keys(u.$unset || {})) put(k, undefined);
  for (const [k, v] of Object.entries(u.$set || {})) put(k, v);
  if (u.$push) out.targetHistory = [...(out.targetHistory || []), ...u.$push.targetHistory.$each];
  return out;
};
const base = (over = {}) => ({ goals: { targetWeightKg: 72, weeklyPaceKg: 0.5, ...over.goals }, plan: { active: true, targetKg: 80, paceKg: 0.75, ...over.plan }, targetHistory: over.history });

test('planOf reads target and pace from goals, and a plan without a target is not active', () => {
  const v = W.planOf(base());
  assert.deepEqual([v.targetKg, v.paceKg, v.active], [72, 0.5, true]);
  assert.equal(W.planOf(base({ goals: { targetWeightKg: null } })).active, false);
});

test('clearing the goal weight turns the plan off', () => {
  assert.equal(W.withGoalEffects({ 'goals.targetWeightKg': null })['plan.active'], false);
  assert.equal('plan.active' in W.withGoalEffects({ 'goals.targetWeightKg': 70 }), false);
});

test('a weight goal shows the profile goal weight; other goals are untouched', () => {
  const [a, b] = W.goalsWithTarget([{ metric: 'weight', target: 78 }, { metric: 'workouts', target: 12 }], { goals: { targetWeightKg: 72 } });
  assert.deepEqual([a.target, b.target], [72, 12]);
});

test('migration: the goals win, the old copies are removed and noted', () => {
  const p = base();
  const q = apply(p, W.migrationFor(p, { today: '2026-12-16' }));
  assert.deepEqual([q.goals.targetWeightKg, q.goals.weeklyPaceKg, q.plan.targetKg, q.plan.paceKg, q.plan.active], [72, 0.5, undefined, undefined, true]);
  assert.deepEqual(q.targetHistory.map((h) => [h.key, h.from, h.reason]), [['targetWeightKg', 80, 'merged'], ['weeklyPaceKg', 0.75, 'merged']]);
});

test('migration: an empty goal stays empty and the plan is turned off', () => {
  const p = base({ goals: { targetWeightKg: null } });
  const q = apply(p, W.migrationFor(p, { today: '2026-12-16' }));
  assert.deepEqual([q.goals.targetWeightKg, q.plan.active], [null, false]);
});

test('migration: manual mode takes the coach pace unless the person changed pace later', () => {
  const changelog = [{ date: '2026-12-10', action: 'EASE_PACE' }];
  const manual = { goals: { calorieMode: 'manual' } };
  assert.equal(W.migrationFor(base(manual), { changelog, today: '2026-12-16' }).$set['goals.weeklyPaceKg'], 0.75);
  const later = base({ ...manual, history: [{ key: 'weeklyPaceKg', date: '2026-12-12' }] });
  assert.equal(W.migrationFor(later, { changelog, today: '2026-12-16' }).$set, undefined);
  assert.equal(W.migrationFor(base(), { changelog, today: '2026-12-16' }).$set, undefined);   // auto mode
});
