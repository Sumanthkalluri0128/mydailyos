const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkouts, idFromClientId } = require('../lib/workoutHistory');

test('workout ids from the client ids the apps use', () => {
  assert.equal(idFromClientId('wp-abc'), 'abc'); assert.equal(idFromClientId('bp-wp-abc'), 'abc'); assert.equal(idFromClientId('ws-abc'), 'abc');
  assert.equal(idFromClientId('wp-skip-2026-11-30'), ''); assert.equal(idFromClientId('manual-1'), '');
});
test('a workout that only left lifts and a calorie entry (phone) still becomes a workout', () => {
  const out = buildWorkouts({
    lifts: [{ sessionId: 's1', date: '2026-11-30', title: 'Lower', exerciseId: 'squat', name: 'Barbell Squat', muscles: ['quad-outer'], mode: 'total', sets: [{ reps: 8, weightKg: 30, totalKg: 30 }] }],
    logs: [{ clientId: 'ws-s1', date: '2026-11-30', caloriesBurned: 180, durationMinutes: 35 }],
  });
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].id, out[0].minutes, out[0].kcal, out[0].logClientId], ['s1', 35, 180, 'ws-s1']);
  assert.equal(out[0].exercises[0].sets[0].tk, 30);
});
test('a Smart session adds its unweighted exercises, and the lift adds the muscles', () => {
  const out = buildWorkouts({
    sessions: [{ clientId: 'wp-s2', date: '2026-11-29', title: 'Day 2', minutes: 44, feel: 'good', exercises: [{ id: 'squat', name: 'Squat', sets: [{ reps: 8, weightKg: 30 }] }, { id: 'plank', name: 'Plank', sets: [{ seconds: 40 }] }] }],
    lifts: [{ sessionId: 's2', date: '2026-11-29', exerciseId: 'squat', name: 'Squat', muscles: ['quad-outer'], sets: [{ reps: 8, weightKg: 30, totalKg: 30 }] }],
    logs: [{ clientId: 'bp-wp-s2', date: '2026-11-29', caloriesBurned: 210, durationMinutes: 45 }],
  });
  assert.equal(out.length, 1); assert.equal(out[0].smart, true); assert.equal(out[0].kcal, 210); assert.equal(out[0].minutes, 44);
  assert.deepEqual(out[0].exercises.map((e) => e.id), ['squat', 'plank']);
  assert.deepEqual(out[0].exercises[0].muscles, ['quad-outer']);
});
test('skipped sessions and unrelated calorie entries are ignored; newest day first', () => {
  const out = buildWorkouts({ sessions: [{ clientId: 'wp-skip-1', date: '2026-11-01', status: 'skipped', exercises: [] }], logs: [{ clientId: 'manual-9', date: '2026-11-02', caloriesBurned: 50 }, { clientId: 'wp-old', date: '2026-10-01', notes: 'Day 1 (Workout Plans)', caloriesBurned: 90, durationMinutes: 20 }, { clientId: 'wp-new', date: '2026-11-20', caloriesBurned: 90, durationMinutes: 20 }] });
  assert.deepEqual(out.map((x) => x.id), ['new', 'old']);
  assert.equal(out[1].title, 'Day 1');
});
