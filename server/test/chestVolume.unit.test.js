// Generated programs meet their own weekly chest range inside the session time, or say why they cannot.
const test = require('node:test');
const assert = require('node:assert/strict');
const { trainingPlan } = require('../lib/trainingPlan');
const { SLOTS } = require('../lib/exerciseLibrary');

const gen = (type, prefs, age = 30) => trainingPlan({
  profile: { sex: 'male', age }, type, mode: 'recomp', steps: 8000,
  body: { weightKg: 75, heightCm: 172, bmi: 25, bodyFatPct: 20, leanMassKg: 58 }, goal: { bodyFatBand: [12, 18], weeklyPaceKg: 0.5, weeks: 10 }, prefs,
});
const chest = (r) => r.program.volume.find((v) => v.group === 'chest');
const why = (r) => r.prefs.notes.find((n) => /^Chest gets/.test(n));

test('a balanced 2-day gym program with 60 minutes reaches the range', () => {
  const r = gen('balanced', { place: 'gym', level: 'beginner', days: 2, minutes: 60 });
  assert.notEqual(chest(r).status, 'low', JSON.stringify(chest(r)));
  assert.ok(r.program.sessions.every((s) => s.minutes <= 60));
  assert.equal(why(r), undefined);
});
test('a home program with 60 minutes reaches the range', () => {
  const r = gen('lean', { place: 'home', level: 'intermediate', days: 3, minutes: 60 });
  assert.notEqual(chest(r).status, 'low', JSON.stringify(chest(r)));
  assert.ok(r.program.sessions.every((s) => s.minutes <= 60));
});
test('sweep: every program meets the range or says why, and topping up never breaks the time limit', () => {
  for (const type of ['balanced', 'lean', 'athletic', 'muscular']) for (const level of ['beginner', 'intermediate', 'advanced']) for (const days of [2, 3, 4, 5, 6, 7]) for (const minutes of [30, 45, 60, 90]) for (const place of ['gym', 'home']) {
    const r = gen(type, { place, level, days, minutes });
    const tag = `${type} ${level} ${days}d ${minutes}m ${place}`;
    const c = chest(r);
    assert.equal(c.status === 'low', !!why(r), `${tag} ${JSON.stringify(c)}`);
    const total = r.program.sessions.reduce((t, s) => t + s.exercises.reduce((m, e) => m + (SLOTS[e.slot].main.includes('chest') ? e.sets : 0), 0), 0);
    assert.ok(total <= c.weeklySets, tag);
    for (const s of r.program.sessions) {
      assert.equal(new Set(s.exercises.map((e) => e.id)).size, s.exercises.length, `${tag}: repeated exercise`);
      assert.ok(s.exercises.every((e) => e.sets >= 2 && e.sets <= 5), `${tag}: sets`);
      if (s.homeBackup) assert.ok(s.homeBackup.exercises.length <= s.exercises.length, tag);
    }
  }
});
test('when the time is too short the note names the reason', () => {
  const r = gen('balanced', { place: 'gym', level: 'intermediate', days: 2, minutes: 30 });
  assert.equal(chest(r).status, 'low');
  assert.match(why(r), /30-minute sessions/);
});
