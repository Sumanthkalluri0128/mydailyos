const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, est1RM, dayTop } = require('../lib/liftSummary');

const row = (exerciseId, date, mode, sets, extra = {}) => ({ exerciseId, name: extra.name || exerciseId, mode, hands: mode === 'each' ? 2 : 0, date, sets, volumeKg: sets.reduce((n, s) => n + (s.totalKg || 0) * s.reps, 0), ...extra });
const s = (reps, weightKg, totalKg = weightKg) => ({ reps, weightKg, totalKg });

test('est1RM: Epley, zero for unloaded sets', () => {
  assert.equal(est1RM(100, 1), 100);
  assert.equal(est1RM(60, 10), 80);
  assert.equal(est1RM(0, 10), 0);
  assert.equal(est1RM(50, 0), 0);
});

test('a dumbbell lift keeps the per-dumbbell number and tracks the trend', () => {
  const out = summarize([
    row('db-curl', '2026-11-01', 'each', [s(10, 10, 20), s(10, 10, 20)]),
    row('db-curl', '2026-11-08', 'each', [s(10, 12, 24), s(8, 12, 24)]),
    row('db-curl', '2026-11-15', 'each', [s(10, 14, 28)]),
  ]);
  assert.equal(out.length, 1);
  const x = out[0];
  assert.equal(x.mode, 'each');
  assert.equal(x.sessions, 3);
  assert.equal(x.best.topKg, 14);
  assert.equal(x.best.date, '2026-11-15');
  assert.deepEqual(x.change, { kg: 4, since: '2026-11-01' });
  assert.equal(x.last.totalKg, 28);          // 2 x 14 moved in all
  assert.deepEqual(x.series.map((p) => p.topKg), [10, 12, 14]);
  assert.equal(x.series[0].volumeKg, 400);   // 20 kg x 10 reps x 2 sets
});

test('assisted machine: LESS help is better', () => {
  const out = summarize([
    row('assist-pull', '2026-11-01', 'assist', [s(8, 30, 40)]),
    row('assist-pull', '2026-11-10', 'assist', [s(8, 20, 50)]),
    row('assist-pull', '2026-11-20', 'assist', [s(8, 25, 45)]),
  ]);
  assert.equal(out[0].best.topKg, 20);
  assert.equal(out[0].best.date, '2026-11-10');
  assert.equal(dayTop({ mode: 'assist', sets: [s(5, 30), s(5, 15)] }), 15);
});

test('body weight with nothing added reports 0 extra and still counts reps', () => {
  const out = summarize([row('pushup', '2026-11-02', 'bw', [s(12, 0, 70), s(10, 0, 70)])]);
  assert.equal(out[0].last.topKg, 0);
  assert.equal(out[0].last.reps, 22);
  assert.equal(out[0].series[0].bestReps, 12);
  assert.equal(out[0].change, null);       // one day is not a trend
});

test('exercises come back most recent first and unknown modes fall back to total', () => {
  const out = summarize([
    row('a', '2026-10-01', 'total', [s(5, 50)]),
    row('b', '2026-11-20', 'weird', [s(5, 20)]),
    row('c', '2026-11-05', 'total', [s(5, 20)]),
    { exerciseId: '', date: '2026-11-01', sets: [] },   // junk is ignored
  ]);
  assert.deepEqual(out.map((x) => x.id), ['b', 'c', 'a']);
  assert.equal(out[0].mode, 'total');
});

test('the series is capped to the newest points', () => {
  const rows = Array.from({ length: 60 }, (_, i) => row('squat', `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, 'total', [s(5, 40 + i)]));
  const out = summarize(rows, { maxSeries: 40 });
  assert.equal(out[0].series.length, 40);
  assert.equal(out[0].series[39].topKg, 99);
  assert.equal(out[0].sessions, 60);
});

// ---- progress verdicts --------------------------------------------------------------------------------------------------
const { overviewOf } = require('../lib/liftSummary');
const TODAY = '2026-12-01';

test('progress: same weight but more reps counts as progress (60 kg x 8 -> x 10)', () => {
  const [x] = summarize([
    row('bench', '2026-10-10', 'total', [s(8, 60)]), row('bench', '2026-10-20', 'total', [s(8, 60)]),
    row('bench', '2026-11-12', 'total', [s(10, 60)]), row('bench', '2026-11-28', 'total', [s(10, 60)]),
  ], { today: TODAY });
  assert.equal(x.progress.verdict, 'up');
  assert.equal(x.progress.pct, 5.3);
  assert.deepEqual([x.progress.prior.weightKg, x.progress.prior.reps, x.progress.recent.reps], [60, 8, 10]);
  assert.equal(x.change.kg, 0);            // the old top-weight trend sees nothing: this is what the verdict fixes
});

test('progress: within 2.5% is "same", a clear drop is "down"', () => {
  const same = summarize([
    row('a', '2026-10-12', 'total', [s(5, 100)]), row('a', '2026-10-20', 'total', [s(5, 100)]),
    row('a', '2026-11-10', 'total', [s(5, 101)]), row('a', '2026-11-20', 'total', [s(5, 101)]),
  ], { today: TODAY })[0];
  assert.equal(same.progress.verdict, 'same');
  const down = summarize([
    row('b', '2026-10-12', 'total', [s(6, 80)]), row('b', '2026-10-20', 'total', [s(6, 80)]),
    row('b', '2026-11-10', 'total', [s(6, 70)]), row('b', '2026-11-20', 'total', [s(6, 70)]),
  ], { today: TODAY })[0];
  assert.equal(down.progress.verdict, 'down');
  assert.ok(down.progress.pct < -10);
});

test('progress: unknown until BOTH windows have 2 days, and it says what is missing', () => {
  const thin = summarize([row('c', '2026-11-20', 'each', [s(12, 12, 24)]), row('c', '2026-11-24', 'each', [s(12, 12, 24)])], { today: TODAY })[0];
  assert.equal(thin.progress.verdict, 'unknown');
  assert.equal(thin.progress.needHistory, true);       // no earlier 4 weeks to compare with
  const oneRecent = summarize([
    row('d', '2026-10-12', 'total', [s(5, 50)]), row('d', '2026-10-20', 'total', [s(5, 50)]), row('d', '2026-11-25', 'total', [s(5, 55)]),
  ], { today: TODAY })[0];
  assert.equal(oneRecent.progress.verdict, 'unknown');
  assert.equal(oneRecent.progress.needMore, 1);        // one more day this month and the verdict appears
  assert.equal(oneRecent.progress.needHistory, false);
});

test('progress: an assisted machine with LESS help is progress', () => {
  const [x] = summarize([
    row('assist-pull', '2026-10-12', 'assist', [s(8, 30, 40)]), row('assist-pull', '2026-10-20', 'assist', [s(8, 30, 40)]),
    row('assist-pull', '2026-11-10', 'assist', [s(8, 20, 50)]), row('assist-pull', '2026-11-20', 'assist', [s(8, 20, 50)]),
  ], { today: TODAY });
  assert.equal(x.progress.verdict, 'up');
});

test('progress: a body-weight move with nothing added is judged by reps; dumbbell scores are per dumbbell', () => {
  const [p] = summarize([
    row('pushup', '2026-10-12', 'bw', [s(10, 0, 0)]), row('pushup', '2026-10-20', 'bw', [s(10, 0, 0)]),
    row('pushup', '2026-11-10', 'bw', [s(14, 0, 0)]), row('pushup', '2026-11-20', 'bw', [s(14, 0, 0)]),
  ], { today: TODAY });
  assert.equal(p.progress.metric, 'reps');
  assert.equal(p.progress.verdict, 'up');
  const [d] = summarize([row('db', '2026-11-20', 'each', [s(10, 12, 24)])], { today: TODAY });
  assert.equal(d.series[0].score, 16);                 // 12 kg x 10 reps -> 16 kg estimated max for ONE dumbbell, not 32 for two
});

test('progress: a plateau needs 3 days and 2 weeks without a new high, while the verdict is "same"', () => {
  const flat = (id, dates) => dates.map((d) => row(id, d, 'total', [s(10, 45)]));
  const [x] = summarize(flat('lat', ['2026-10-14', '2026-10-21', '2026-11-04', '2026-11-11', '2026-11-18', '2026-11-27']), { today: TODAY });
  assert.equal(x.progress.verdict, 'same');
  assert.equal(x.progress.plateau.since, '2026-10-14');
  assert.ok(x.progress.plateau.weeks >= 6);
  // a fresh lift with only a few days is not a plateau yet
  const [y] = summarize(flat('new', ['2026-11-20', '2026-11-24', '2026-11-27']), { today: TODAY });
  assert.equal(y.progress.plateau, null);
  // a lift that is going up is never a plateau
  const [z] = summarize([...flat('up', ['2026-10-14', '2026-10-21']), row('up', '2026-11-10', 'total', [s(10, 50)]), row('up', '2026-11-20', 'total', [s(10, 55)])], { today: TODAY });
  assert.equal(z.progress.plateau, null);
});

test('progress: a lift that has not been trained for a month is not flagged as a plateau', () => {
  const [x] = summarize(['2026-08-01', '2026-08-08', '2026-08-15', '2026-08-22'].map((d) => row('old', d, 'total', [s(8, 40)])), { today: TODAY });
  assert.equal(x.progress.plateau, null);
});

test('progress: newBest marks a day that beat every earlier day', () => {
  const [x] = summarize([row('sq', '2026-11-10', 'total', [s(5, 80)]), row('sq', '2026-11-24', 'total', [s(5, 90)])], { today: TODAY });
  assert.equal(x.progress.newBest, true);
  const [y] = summarize([row('sq', '2026-11-10', 'total', [s(5, 90)]), row('sq', '2026-11-24', 'total', [s(5, 80)])], { today: TODAY });
  assert.equal(y.progress.newBest, false);
});

test('overview: median change and the counts for the headline card', () => {
  const mk = (id, a, b) => [
    row(id, '2026-10-12', 'total', [s(5, a)]), row(id, '2026-10-20', 'total', [s(5, a)]),
    row(id, '2026-11-10', 'total', [s(5, b)]), row(id, '2026-11-20', 'total', [s(5, b)]),
  ];
  const list = summarize([...mk('x1', 100, 110), ...mk('x2', 50, 55), ...mk('x3', 60, 60), ...mk('x4', 80, 70), ...mk('thin', 0, 0).slice(0, 1)], { today: TODAY });
  const o = overviewOf(list);
  assert.deepEqual([o.up, o.same, o.down, o.lifts], [2, 1, 1, 4]);
  assert.equal(o.status, 'up');
  assert.equal(o.pct, 5);            // median of +10, +10, 0, -12.5 -> (0 + 10) / 2
  assert.equal(overviewOf([]).status, 'unknown');
});
