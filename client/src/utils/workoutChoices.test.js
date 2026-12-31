// The two workout choices (flag "workout-choices") on the web: the wording rules, and two devices editing plans.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHOICES_FLAG, choiceOf, choiceTitle } from './workoutChoice.js';
import { reconcile, plansKey } from './customPlanSync.js';

test('Classic only when picked; automatic is the recommended plan', () => {
  assert.equal(CHOICES_FLAG, 'workout-choices');
  assert.deepEqual(['auto', 'classic', 'custom:a', undefined].map(choiceOf), ['recommended', 'classic', 'own', 'recommended']);
  assert.equal(choiceTitle('custom:a', 'Legs'), 'My own plan: Legs');
});

const p = (id, name) => ({ id, name, days: [] });
const state = (plans, base) => ({ plans, source: 'auto', sync: { base: plansKey(base), source: 'auto', sourceAt: 0 } });
const remote = (plans, removed = []) => ({ plans, removed, source: 'auto', plansAt: 9, sourceAt: 0 });

test('editing one plan here keeps the phone\'s edit to another', () => {
  const base = [p('a', 'A'), p('b', 'B')];
  const r = reconcile(state([p('a', 'A web'), p('b', 'B')], base), remote([p('a', 'A'), p('b', 'B phone'), p('c', 'C phone')]));
  assert.deepEqual(r.plans.map((x) => x.name), ['A web', 'B phone', 'C phone']);
  assert.equal(r.pushPlans, true);
});

test('a plan deleted on either device stays deleted', () => {
  const base = [p('a', 'A'), p('b', 'B')];
  assert.deepEqual(reconcile(state([p('b', 'B')], base), remote(base)).plans.map((x) => x.id), ['b']);              // deleted here
  assert.deepEqual(reconcile(state([p('a', 'A2'), p('b', 'B')], base), remote([p('a', 'A')], ['b'])).plans.map((x) => x.id), ['a']);   // on the phone
});

test('the screens are behind the flag, and the old planner link opens the Week view', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const f of ['pages/WorkoutPlanPage.jsx', 'pages/GymLogPage.jsx', 'pages/ExercisePage.jsx', 'components/Training.jsx', 'components/AppNav.jsx', 'components/GoalsHub.jsx']) assert.match(read(f), /useFlag\(CHOICES_FLAG/);
  assert.match(read('App.jsx'), /currentPage === "wplanner" && workoutChoices/);
});
