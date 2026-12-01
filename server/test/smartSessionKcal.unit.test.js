// The Smart-plan workout's calorie entry: the app's own number when it sends one, else the shared model from the sets; never a 70 kg guess.
const test = require('node:test');
const assert = require('node:assert/strict');
const { smartSessionKcal } = require('../lib/smartSessionKcal');
const E = require('../lib/energy');
const fx = require('./fixtures/session-kcal-fixtures.json');

// the user's 25 sets, as the route cleans them (done exercises with sets)
const byName = {};
for (const s of fx.userSession.sets) (byName[s.name] = byName[s.name] || { id: s.name.toLowerCase().replace(/\W+/g, '-'), name: s.name, done: true, sets: [] }).sets.push({ reps: s.reps, seconds: 0 });
const exercises = Object.values(byName);

test('the number the app showed is stored as is (rounded), so History, the summary and the server entry agree', () => {
  assert.equal(smartSessionKcal({ exercises, kg: 78.7, minutes: 76, sent: 115 }), 115);
  assert.equal(smartSessionKcal({ exercises, kg: 78.7, minutes: 76, sent: 115.4 }), 115);
  assert.equal(smartSessionKcal({ exercises, kg: 0, minutes: 76, sent: 115 }), 115);     // even before the profile weight is known
});

test('an older app that sends no number gets the shared model from the sets: 115 for the screenshot workout, not 419', () => {
  for (const sent of [undefined, null, '', 'abc', -1, 99999]) assert.equal(smartSessionKcal({ exercises, kg: 78.7, minutes: 76, sent }), 115, String(sent));
  assert.equal(smartSessionKcal({ exercises, kg: 78.7, minutes: 76 }), E.sessionKcal({ sets: fx.userSession.sets, kg: 78.7, countedMinutes: 76 }));
});

test('no weight and no number from the app: no calorie entry (null), never a default weight', () => {
  assert.equal(smartSessionKcal({ exercises, kg: 0, minutes: 76 }), null);
  assert.equal(smartSessionKcal({ exercises, kg: undefined, minutes: 76 }), null);
});

test('timed sets use their seconds and skipped exercises count for nothing', () => {
  const ex = [{ id: 'plank', name: 'Plank', done: true, sets: [{ reps: 0, seconds: 45 }] }, { id: 'curl', name: 'Biceps Curl', done: false, sets: [{ reps: 12, seconds: 0 }] }];
  assert.equal(smartSessionKcal({ exercises: ex, kg: 80, minutes: 0 }), E.sessionKcal({ sets: [{ cat: '', name: 'Plank', unit: 'sec', reps: 45 }], kg: 80, countedMinutes: 0 }));
});
