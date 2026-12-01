// A planned day (warm-up + main sets + cool-down): minutes and kcal from the same numbers, on the server, the website and the phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const fx = require('./fixtures/plan-estimate-fixture.json');

const burn = (met, kg, min) => (Math.max(0, met - 1) * 3.5 * kg) / 200 * min;      // (MET - 1) x 3.5 x kg / 200 per minute, written out
const day = fx.plan.days[0];
const main = day.items.map((i) => ({ cat: i.cat, name: i.name, unit: i.unit === 'seconds' ? 'sec' : i.unit, sets: i.sets, reps: i.reps }));

test('the fixture day: every part worked out by hand', () => {
  const kg = fx.kg, e = E.plannedDayEstimate({ main, warm: day.warm, cool: day.cool, kg });
  const rest = burn(2, kg, 1);                                                      // 60 s between sets at MET 2, not at lifting intensity
  const bench = 3 * (burn(6, kg, 30 / 60) + rest), raise = 4 * (burn(4.5, kg, 45 / 60) + rest), plank = 3 * (burn(4, kg, 45 / 60) + rest), walk = burn(5, kg, 15);
  const warm = burn(3.8, kg, 3) + burn(2.8, kg, 0.5), cool = burn(2.3, kg, 1) + burn(3, kg, 2);   // "30 sec / side" = 1 min; a move you typed counts MET 3
  assert.equal(e.mainKcal, Math.round(bench + raise + plank + walk));
  assert.equal(e.warmKcal, Math.round(warm)); assert.equal(e.coolKcal, Math.round(cool));
  assert.equal(e.totalKcal, Math.round(bench + raise + plank + walk + warm + cool));
  assert.equal(e.mainMin, Math.round(3 * 1.5 + 4 * 1.75 + 3 * 1.75 + 15));
  assert.equal(e.totalMin, Math.round(3.5 + 31.75 + 3));
  assert.deepEqual([e.totalMin, e.totalKcal], [38, 151]);
});

test('the minutes need no weight; every kcal is null until the weight is a real number (no 70 kg)', () => {
  for (const kg of [undefined, null, 0, -3, NaN, '']) {
    const e = E.plannedDayEstimate({ main, warm: day.warm, cool: day.cool, kg });
    assert.equal(e.totalMin, 38);
    for (const k of ['warmKcal', 'mainKcal', 'coolKcal', 'totalKcal']) assert.equal(e[k], null, `${String(kg)} ${k}`);
  }
});

test('a plan day with nothing in it is zero minutes', () => {
  const e = E.plannedDayEstimate({ main: [], warm: [], cool: [], kg: 80 });
  assert.deepEqual([e.totalMin, e.totalKcal], [0, 0]);
});

test('the kit table: the warm-up and cool-down intensities, and 3 for a move that is not in it', () => {
  assert.equal(Object.keys(E.KIT_MET).length, 29);
  assert.equal(E.kitMetOf('wu-walk'), 3.8); assert.equal(E.kitMetOf('cd-breath'), 1.5); assert.equal(E.kitMetOf('my-own-move'), 3);
});

test('a planned set and a logged set cost the same (planned day == the workout summary for the same sets)', () => {
  const kg = 78.7;
  const planned = E.plannedDayEstimate({ main: [{ cat: 'Chest', name: 'Barbell Bench Press', unit: 'reps', sets: 3, reps: '10' }], kg }).mainKcal;
  const logged = E.sessionKcal({ sets: [1, 2, 3].map(() => ({ cat: 'Chest', name: 'Barbell Bench Press', unit: 'reps', reps: 10 })), kg, countedMinutes: 0 });
  assert.equal(planned, logged);
});
