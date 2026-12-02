const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeLiftSources } = require('../lib/liftSources');
const { summarize, overviewOf } = require('../lib/liftSummary');

const lift = (exerciseId, date, sets, extra = {}) => ({ exerciseId, name: extra.name || 'Bench Press', mode: 'total', hands: 0, date, sets, volumeKg: 0, ...extra });
const s = (reps, weightKg, totalKg = weightKg) => ({ reps, weightKg, totalKg });
const log = (date, name, sets, extra = {}) => ({ clientId: `gym-${date}-${name}`, date, activityName: name, category: 'Chest', weightKg: 70, source: 'gymlog', sets, ...extra });

test('an exercise logged on its own joins the SAME lift by name', () => {
  const rows = mergeLiftSources({ lifts: [lift('bench-press', '2026-11-10', [s(8, 60)])], logs: [log('2026-11-20', 'bench press', [{ reps: 10, weightKg: 60 }])] });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.exerciseId), ['bench-press', 'bench-press']);
  assert.equal(rows[1].source, 'log');
});

test('the same lift on the same day is counted once; a workout\'s own calorie entry is ignored', () => {
  const rows = mergeLiftSources({
    lifts: [lift('bench-press', '2026-11-10', [s(8, 60)])],
    logs: [log('2026-11-10', 'Bench Press', [{ reps: 8, weightKg: 60 }]), { ...log('2026-11-12', 'Bench Press', [{ reps: 8, weightKg: 60 }]), clientId: 'ws-abc' }],
  });
  assert.equal(rows.length, 1);
});

test('an unknown exercise gets its own lift; no weight typed means body weight, judged by reps', () => {
  const rows = mergeLiftSources({ logs: [log('2026-11-22', 'Push-up', [{ reps: 15, weightKg: 0 }]), log('2026-11-23', 'Cable Fly', [{ reps: 12, weightKg: 20 }])] });
  assert.deepEqual(rows.map((r) => [r.exerciseId, r.mode]), [['log:push-up', 'bw'], ['log:cable-fly', 'total']]);
});

test('a dumbbell lift keeps its meaning: a typed 12 kg is 12 per hand, 24 in all', () => {
  const rows = mergeLiftSources({ lifts: [lift('db-curl', '2026-10-01', [s(10, 10, 20)], { name: 'DB Curl', mode: 'each', hands: 2 })], logs: [log('2026-11-01', 'db curl', [{ reps: 10, weightKg: 12 }])] });
  assert.equal(rows[1].mode, 'each');
  assert.equal(rows[1].sets[0].totalKg, 24);
});

test('Smart-program sessions fill in days that have no lift row', () => {
  const rows = mergeLiftSources({
    lifts: [lift('squat', '2026-11-10', [s(5, 80)], { name: 'Squat' })],
    sessions: [{ date: '2026-10-01', status: 'done', exercises: [{ id: 'squat', name: 'Squat', sets: [{ reps: 5, weightKg: 70, mode: 'total', totalKg: 70 }] }] }, { date: '2026-11-10', status: 'done', exercises: [{ id: 'squat', name: 'Squat', sets: [{ reps: 5, weightKg: 80 }] }] }, { date: '2026-11-11', status: 'skipped', exercises: [{ id: 'squat', name: 'Squat', sets: [{ reps: 5, weightKg: 99 }] }] }],
  });
  assert.deepEqual(rows.map((r) => r.date).sort(), ['2026-10-01', '2026-11-10']);   // the same-day one is not doubled, the skipped one is ignored
});

test('progress uses every source together: workout + Gym log + Smart session', () => {
  const rows = mergeLiftSources({
    lifts: [lift('bench-press', '2026-10-12', [s(8, 60)]), lift('bench-press', '2026-10-20', [s(8, 60)])],
    sessions: [],
    logs: [log('2026-11-12', 'Bench Press', [{ reps: 10, weightKg: 60 }]), log('2026-11-24', 'bench press', [{ reps: 10, weightKg: 60 }])],
  });
  const [x] = summarize(rows, { today: '2026-12-01' });
  assert.equal(x.progress.verdict, 'up');             // two days from the workout flow before, two from the Gym log now
  assert.equal(x.sessions, 4);
});

test('same day logged twice counts as ONE day for the verdict', () => {
  const [x] = summarize([
    lift('a', '2026-10-12', [s(5, 100)]), lift('a', '2026-10-12', [s(5, 100)], { sessionId: 'second' }),
    lift('a', '2026-11-20', [s(5, 120)]), lift('a', '2026-11-20', [s(5, 120)], { sessionId: 'second' }),
  ], { today: '2026-12-01' });
  assert.equal(x.progress.verdict, 'unknown');        // 1 day in each window, not 2
});

test('since you started: compares your first days with your latest, and can go down', () => {
  const dates = ['2026-03-01', '2026-03-08', '2026-09-01', '2026-11-20', '2026-11-27'];
  const up = summarize(dates.map((d, i) => lift('u', d, [s(5, [50, 50, 70, 80, 80][i])])), { today: '2026-12-01' })[0];
  assert.equal(up.progress.allTime.verdict, 'up');
  assert.equal(up.progress.allTime.since, '2026-03-01');
  assert.equal(up.progress.allTime.pct, 60);
  const down = summarize(dates.map((d, i) => lift('d', d, [s(5, [100, 100, 90, 80, 80][i])])), { today: '2026-12-01' })[0];
  assert.equal(down.progress.allTime.verdict, 'down');   // best ever is far back; "since the start" still shows the slip
  const young = summarize([lift('y', '2026-11-25', [s(5, 50)]), lift('y', '2026-11-27', [s(5, 55)])], { today: '2026-12-01' })[0];
  assert.equal(young.progress.allTime, null);            // under 2 weeks of history is not a trend
});

test('overview carries the 3-month and since-you-started headlines too', () => {
  const dates = ['2026-03-01', '2026-03-08', '2026-09-01', '2026-11-20', '2026-11-27'];
  const list = summarize(dates.map((d, i) => lift('u', d, [s(5, [50, 50, 70, 80, 80][i])])), { today: '2026-12-01' });
  const o = overviewOf(list);
  assert.equal(o.periods.all.status, 'up');
  assert.equal(o.periods.all.pct, 60);
  assert.equal(o.periods.all.lifts, 1);
  assert.ok(['up', 'same', 'down', 'unknown'].includes(o.periods['3m'].status));
});
