// Fresh start (v88): the reset day (Profile.analysisFrom) is read through ONE helper (lib/analysisWindow.js).
// Pure checks (no database): the helper itself, the pure engines fed old rows, and a source scan that fails when an analysis path skips the clamp.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../lib/analysisWindow');
const { measuredFrom } = require('../lib/measuredMaintenance');
const { buildAchievements } = require('../lib/achievements');
const { computeStreaks } = require('../lib/streaks');
const { adapt } = require('../lib/bodyPlanAdapt');

const P = { analysisFrom: '2026-12-10' };

test('clampFrom is max(from, analysisFrom); no reset day leaves the window alone', () => {
  assert.equal(W.clampFrom(P, '2026-11-01'), '2026-12-10');
  assert.equal(W.clampFrom(P, '2026-12-12'), '2026-12-12');
  assert.equal(W.clampFrom({ analysisFrom: '' }, '2026-11-01'), '2026-11-01');
  assert.equal(W.clampFrom(null, '2026-11-01'), '2026-11-01');
  assert.equal(W.clampFrom({}, '2026-11-01'), '2026-11-01');
  assert.equal(W.clampFrom({ analysisFrom: 'junk' }, '2026-11-01'), '2026-11-01');
});

test('isBefore is pure and false without a reset day', () => {
  assert.equal(W.isBefore(P, '2026-12-09'), true);
  assert.equal(W.isBefore(P, '2026-12-10'), false);
  assert.equal(W.isBefore({}, '2000-01-01'), false);
  assert.equal(W.isBefore(null, '2000-01-01'), false);
});

test('clampRange / clampFilter raise only the lower end', () => {
  assert.deepEqual(W.clampRange(P, { $gte: '2026-11-01', $lte: '2026-12-14' }), { $gte: '2026-12-10', $lte: '2026-12-14' });
  assert.deepEqual(W.clampRange(P, { $gt: '2026-11-01', $lte: '2026-12-14' }), { $lte: '2026-12-14', $gte: '2026-12-10' });
  assert.deepEqual(W.clampRange(P, { $gt: '2026-12-11', $lte: '2026-12-14' }), { $gt: '2026-12-11', $lte: '2026-12-14' });
  assert.deepEqual(W.clampRange(P, { $lte: '2026-12-14' }), { $lte: '2026-12-14', $gte: '2026-12-10' });
  assert.deepEqual(W.clampFilter(P, { userId: 1 }), { userId: 1, date: { $gte: '2026-12-10' } });
  assert.deepEqual(W.clampFilter({}, { userId: 1 }), { userId: 1 });
  assert.deepEqual(W.keepRows(P, [{ date: '2026-12-09' }, { date: '2026-12-10' }]), [{ date: '2026-12-10' }]);
});

const day = (date, o = {}) => ({ date, calories: 0, weightKg: null, weighIn: false, waterMl: 0, exerciseMinutes: 0, tasksCompleted: 0, habitsCompleted: 0, ...o });
const range = (from, n) => Array.from({ length: n }, (_, i) => { const d = new Date(Date.parse(from + 'T00:00:00Z') + i * 86400000); return d.toISOString().slice(0, 10); });

test('measuredFrom: old rows in the list change nothing once the reset day is set', () => {
  const profile = { sex: 'male', age: 30, heightCm: 175, currentWeightKg: 80, activityLevel: 'moderate', goals: { targetWeightKg: 75, weeklyPaceKg: 0.5 } };
  const dates = range('2026-10-20', 56);   // up to 2026-12-14
  const old = dates.map((d, i) => day(d, { calories: 2600 - (i % 5) * 50, weightKg: 90 - i * 0.05, weighIn: i % 3 === 0 }));
  const fresh = old.filter((d) => d.date >= P.analysisFrom);
  const withOld = measuredFrom({ ...profile, ...P }, old, '2026-12-14');
  const without = measuredFrom({ ...profile, ...P }, fresh, '2026-12-14');
  assert.deepEqual(withOld, without);
});

test('streak and badge engines: history rows filtered at the reset day equal a history that never had them', () => {
  const dates = range('2026-11-01', 44);
  const all = dates.map((d) => day(d, { calories: 1800, waterMl: 3200, exerciseMinutes: 30 }));
  const fresh = all.filter((d) => d.date >= P.analysisFrom);
  const a = buildAchievements({ days: W.keepRows(P, all), totals: { workouts: fresh.length }, goals: {}, today: '2026-12-14' });
  const b = buildAchievements({ days: fresh, totals: { workouts: fresh.length }, goals: {}, today: '2026-12-14' });
  assert.deepEqual(a, b);
  assert.equal(a.streaks.logging.current, 5);
  const foodDates = dates.filter((d) => d >= P.analysisFrom);
  assert.equal(computeStreaks(foodDates, '2026-12-14', { freeze: true }).longest, 5);
});

test('bodyPlanAdapt: week counting starts at the reset day and older sessions change nothing', () => {
  const { bodyPlan } = require('../lib/bodyPlan');
  const { addDays } = require('../lib/dates');
  const plan = bodyPlan({ profile: { sex: 'male', age: 30, heightCm: 178, currentWeightKg: 75, goals: {} }, type: 'athletic', measures: {}, prefs: { place: 'gym', level: 'beginner', days: 3, minutes: 60 } });
  const prog = plan.training.program;
  const today = '2026-12-16';
  const reset = { analysisFrom: '2026-12-14' };
  const oldSess = [0, 1, 2, 3, 4, 5].map((k) => ({ date: addDays('2026-11-02', k * 7), sessionId: 'A', status: 'done', feel: 'good', phase: 'build', pain: [],
    exercises: prog.sessions[0].exercises.map((e) => ({ id: e.id, slot: e.slot, name: e.name, done: true, sets: Array.from({ length: e.sets }, () => ({ reps: 9, weightKg: 20 })) })) }));
  const run = (sessions) => adapt({ program: prog, prefs: { level: 'beginner', days: 3, limits: [] }, mode: plan.mode, today, startedOn: W.clampFrom(reset, ''), maxDays: 4, sessions: W.keepRows(reset, sessions) });
  assert.deepEqual(run(oldSess), run([]));
  assert.equal(W.clampFrom(reset, '2026-10-01'), '2026-12-14', 'a saved body-plan start before the reset day is lifted to it');
});

// ---- source scan: a new analysis path must not read a window without the clamp -------------------------------------
const root = path.join(__dirname, '..');
const SOURCES = ['lib', 'routes'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
const CALL = /\b(buildHistory|weightPoints|weightEntries)\(/g;
// Reads that are deliberately NOT analysis (they show or export what is stored, or only supply a value for one date). Key: file -> reason.
const NOT_ANALYSIS = {
  'lib/progress.js': 'the history builder itself and the single-day view',
  'lib/analysisWindow.js': 'defines the helpers (weightsFor clamps its filter)',
  'lib/weightData.js': 'the weight reader itself',
  'lib/steps.js': 'weight of one date, only to turn that day\'s steps into calories',
  'routes/accountRoutes.js': 'the PDF report over a range the person chose (like Export)',
  'routes/healthRoutes.js': 'measurement chart: weight chart stays complete',
  'routes/mealPlanRoutes.js': 'Home budget of the planned days (display)',
  'routes/foodRoutes.js': 'fit check budget for one day',
};
const NOT_ANALYSIS_CALLS = { 'routes/progressRoutes.js': ['buildHistory(req.user.id, from, to)', "weightEntries(uid, {}, { limit: 1500 })"] };   // History and the weight list

test('every analysis read of history or weigh-ins goes through the analysisWindow helpers', () => {
  const bad = [];
  for (const f of SOURCES) {
    if (NOT_ANALYSIS[f]) continue;
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const lines = src.split('\n');
    let m; CALL.lastIndex = 0;
    while ((m = CALL.exec(src))) {
      const at = src.slice(0, m.index).split('\n').length - 1;
      const text = lines[at];
      if (/function\s+(buildHistory|weightPoints|weightEntries)|require\(/.test(text)) continue;
      if ((NOT_ANALYSIS_CALLS[f] || []).some((c) => text.includes(c))) continue;
      const context = lines.slice(Math.max(0, at - 14), at + 1).join('\n');
      if (!/clamp(From|Filter|Range)|windowFor|weightsFor|foodDatesFor|keepRows/.test(context)) bad.push(`${f}:${at + 1}  ${text.trim().slice(0, 100)}`);
    }
  }
  assert.deepEqual(bad, [], `these calls skip lib/analysisWindow.js (use clampFrom / clampFilter, or list the file in NOT_ANALYSIS with a reason):\n${bad.join('\n')}`);
});

test('lifetimeTotals, weekly digest, journey and simple loaders all import the helper', () => {
  for (const f of ['lib/progress.js', 'lib/planData.js', 'lib/measuredMaintenance.js', 'lib/dailyCoachData.js', 'lib/weeklyDigest.js', 'lib/journeyData.js', 'lib/simpleData.js', 'lib/microData.js', 'routes/coachRoutes.js', 'routes/planRoutes.js', 'routes/bodyPlanRoutes.js', 'routes/progressRoutes.js', 'routes/wrappedRoutes.js', 'routes/liftRoutes.js']) {
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /analysisWindow/, f);
  }
});
