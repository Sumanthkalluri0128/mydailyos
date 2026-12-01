// The ONE workout calorie model (energy.sessionKcal): the lifting work set by set, warm-up / cool-down that was done, and only a light MET 2 for the rest of the clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');
const fx = require('./fixtures/session-kcal-fixtures.json');

// the textbook formula, written out here on purpose so the test does not just echo the code: (MET - 1) x 3.5 x kg / 200 per minute
const burn = (met, kg, min) => (Math.max(0, met - 1) * 3.5 * kg) / 200 * min;
// one set of lifts, worked out by hand: the seconds you are LIFTING (3 s a rep) at the working MET, plus the rest after it (60 s) at the resting-between-sets MET 2
const liftSet = (met, kg, reps, restSec = 60) => burn(met, kg, (reps * 3) / 60) + burn(2, kg, restSec / 60);

test('the screenshot workout (76 min, 25 sets, 78.7 kg) is about 115 kcal (was 227 when the rests counted at lifting intensity), not the flat-MET 416', () => {
  const u = fx.userSession;
  assert.equal(u.sets.length, 25);
  const p = E.sessionKcalParts({ sets: u.sets, kg: u.kg, countedMinutes: u.countedMinutes });
  assert.equal(p.total, u.expect.total);
  assert.ok(p.total >= u.expect.range[0] && p.total <= u.expect.range[1], `${p.total} is outside ${u.expect.range}`);
  assert.equal(p.setsKcal, u.expect.setsKcal);                 // the lifting AND the rests between sets, each at its own MET
  assert.equal(p.leftoverKcal, u.expect.leftoverKcal);          // the other ~37 min at MET 2
  assert.equal(p.modelledMin, u.expect.modelledMin); assert.equal(p.leftoverMin, u.expect.leftoverMin);
  assert.equal(E.sessionKcal({ sets: u.sets, kg: u.kg, countedMinutes: u.countedMinutes }), u.expect.total);
  const flat = Math.round(burn(E.sessionMet('strength'), u.kg, u.countedMinutes));
  assert.equal(flat, 419);                                       // what a flat MET 5 over the wall clock gives (the phone showed 414-416)
  assert.ok(p.total < flat * 0.62);
});

test('the pieces add up: sets + kit, each worked out by hand; the 60 min on the clock adds nothing', () => {
  const c = fx.cases[3];                                          // 3 x 8 bench + 2 warm-up + 2 cool-down items, 60 min, 78.7 kg
  const kg = c.kg;
  const setMin = (8 * 3 + 60) / 60;
  const sets = 3 * liftSet(6, kg, 8);
  const kit = burn(3.5, kg, 3) + burn(2.8, kg, 1) + burn(2.3, kg, 1) + burn(3, kg, 1);   // "10 reps / side" = 1 min, "30 sec / side" = 1 min, a move without a MET counts 3
  const p = E.sessionKcalParts(c);
  assert.equal(p.total, Math.round(sets + kit));
  assert.equal(p.leftoverKcal, 0);                              // the clock is not used when sets were logged: a forgotten phone or a long chat changes nothing
  assert.equal(E.sessionKcal({ ...c, countedMinutes: 15 }), p.total); assert.equal(E.sessionKcal({ ...c, countedMinutes: 180 }), p.total);
  assert.equal(p.kitMin, 6);
});

test('time the model already covers is never charged twice, and the leftover is never negative', () => {
  const c = fx.cases[1];                                          // 5 x 5 squats = 6.25 min modelled, only 5 min counted
  const p = E.sessionKcalParts(c);
  assert.equal(p.leftoverKcal, 0); assert.equal(p.leftoverMin, 0);
  assert.equal(p.total, Math.round(5 * liftSet(6, c.kg, 5)));
  assert.equal(E.sessionKcal({ sets: [], kg: 80, countedMinutes: 10 }), Math.round(burn(2, 80, 10)));   // no sets: the whole time is the light leftover
  assert.equal(E.sessionKcal({ sets: [], kg: 80, countedMinutes: 0 }), 0);
});

test('holds, cardio and a treadmill pace use their own minutes and MET', () => {
  const c = fx.cases[2];
  const plank = burn(4, c.kg, 45 / 60) + burn(2, c.kg, 1);        // holds: 4 MET for their seconds, then 60 s rest at MET 2
  const walk = burn(E.metForPace(9, 3), c.kg, 20);                // a pace beats the per-exercise MET
  const bike = burn(7, c.kg, 10);
  assert.equal(E.sessionKcal(c), Math.round(plank + walk + bike));
});

test('there is no silent default weight: an unknown body weight gives null, never a 70 kg number', () => {
  const base = { sets: fx.userSession.sets, countedMinutes: 76 };
  for (const kg of [0, -5, NaN, undefined, null, '']) assert.equal(E.sessionKcal({ ...base, kg }), null, String(kg));
  assert.equal(E.sessionKcalParts({ ...base, kg: 'abc' }), null);
  assert.equal(E.sessionKcal({ ...base, kg: '78.7' }), 115);      // a number typed as text still counts
});

test('rest stays net of resting energy (REST_MET 1) and the constants are the gym log ones', () => {
  assert.equal(E.REST_MET, 1); assert.equal(E.REST_SEC, 60); assert.equal(E.TEMPO_SEC, 3); assert.equal(E.LEFTOVER_MET, 2);
  assert.equal(E.estimateBurn(1, 80, 60), 0);
  assert.equal(E.setMinutes('reps', { reps: 10 }), 1.5); assert.equal(E.setMinutes('sec', { reps: 30 }), 1.5); assert.equal(E.setMinutes('min', { reps: 12 }), 12);
});

test('sets with no reps and unreadable input are ignored, not counted', () => {
  const p = E.sessionKcalParts({ sets: [{ cat: 'Chest', name: 'Bench', reps: 0 }, null, {}, { cat: 'Chest', name: 'Bench', unit: 'reps', reps: 8 }], kg: 80, countedMinutes: 0 });
  assert.equal(p.modelledMin, 1.4);
  assert.equal(E.sessionKcalParts({ kg: 80 }).total, 0);
  assert.equal(E.sessionKcalParts({ sets: 'x', warm: 'y', kg: 80, countedMinutes: 'z' }).total, 0);
});

test('metFor (the MET while WORKING; rests are counted separately): lifts 6, isolation and core 4.5, holds 4, swings 7, cardio by name', () => {
  assert.equal(E.metFor('Chest', 'Barbell Bench Press', 'reps'), 6);
  assert.equal(E.metFor('Arms', 'Biceps Curl', 'reps'), 4.5);
  assert.equal(E.metFor('Core', 'Dead Hang Knee Tuck', 'reps'), 4.5);
  assert.equal(E.metFor('Core', 'Plank', 'sec'), 4); assert.equal(E.metFor('Legs', 'Farmer Carry', 'sec'), 6);
  assert.equal(E.metFor('Full Body', 'Kettlebell Swing', 'reps'), 7);
  assert.equal(E.metFor('Cardio', 'Outdoor Cycling', 'min'), 7.5); assert.equal(E.metFor('', 'Walking', 'min'), 3.8);
});

test('REST IS NOT COUNTED AS LIFTING: a set is its working seconds at the working MET plus its rest at MET 2', () => {
  const kg = 80, e = { cat: 'Chest', name: 'Barbell Bench Press', unit: 'reps' };
  assert.equal(E.REST_SET_MET, 2);
  assert.equal(E.setWorkMinutes('reps', { reps: 10 }), 0.5); assert.equal(E.setWorkMinutes('sec', { reps: 45 }), 0.75); assert.equal(E.setWorkMinutes('min', { reps: 12 }), 12);
  assert.ok(Math.abs(E.setKcalOf(e, { reps: 10 }, kg) - liftSet(6, kg, 10)) < 1e-9);
  // the old model charged the 60 s rest at the lifting MET too; this one must be clearly lower, and never below the work alone
  const old = burn(6, kg, 1.5);
  assert.ok(E.setKcalOf(e, { reps: 10 }, kg) < old * 0.7);
  assert.ok(E.setKcalOf(e, { reps: 10 }, kg) > burn(6, kg, 0.5));
  // a longer rest costs only the light rest rate (and the clock time grows with it); cardio has no rest at all
  assert.ok(Math.abs(E.setKcalOf(e, { reps: 10, restSec: 180 }, kg) - (burn(6, kg, 0.5) + burn(2, kg, 3))) < 1e-9);
  assert.equal(E.setMinutes('reps', { reps: 10, restSec: 180 }), 3.5);
  assert.ok(Math.abs(E.setKcalOf({ cat: 'Cardio', name: 'Cycling', unit: 'min' }, { reps: 10 }, kg) - burn(7, kg, 10)) < 1e-9);
  // averaged over the set the lifting comes to ~3.3 MET gross, the Compendium figure for a whole resistance session (3.5 MET with rests)
  const grossAvg = 1 + (E.setKcalOf(e, { reps: 10 }, kg) / 1.5) / (3.5 * kg / 200);
  assert.ok(grossAvg > 3 && grossAvg < 3.7, String(grossAvg));
});
