// The website's copy of the energy model must give exactly the same numbers as the server's (and, through the shared
// fixtures, the mobile app's). This catches the "web says one thing, phone says another" class of bug before release.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const server = require('../lib/energy');
const fx = require('./fixtures/energy-fixtures.json');

test('web client energy model == server energy model (fixtures + 3000 random people)', async () => {
  const web = await import(pathToFileURL(path.join(__dirname, '../../client/src/utils/energy.js')).href);
  for (const c of fx.plans) assert.deepEqual(JSON.parse(JSON.stringify(web.expectedEnergy(c.profile))), JSON.parse(JSON.stringify(server.expectedEnergy(c.profile))), c.name);
  for (const c of fx.macros) assert.deepEqual(web.macroTargets(c.calories, c.weightKg, c.direction, c.override), server.macroTargets(c.calories, c.weightKg, c.direction, c.override), c.name);
  for (const c of fx.limits) assert.deepEqual(web.limitTargets(c.calories), server.limitTargets(c.calories));
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sexes = ['male', 'female', 'other', ''], acts = ['sedentary', 'light', 'moderate', 'very_active', 'extra_active'];
  for (let i = 0; i < 3000; i++) {
    const w = 40 + rnd() * 100;
    const p = { age: 16 + Math.floor(rnd() * 60), sex: sexes[Math.floor(rnd() * 4)], heightCm: 140 + Math.floor(rnd() * 60), currentWeightKg: Math.round(w * 10) / 10, activityLevel: acts[Math.floor(rnd() * 5)],
      goals: { targetWeightKg: rnd() < 0.2 ? null : Math.round((w + (rnd() - 0.5) * 40) * 10) / 10, weeklyPaceKg: [0.25, 0.5, 0.75, 1, undefined][Math.floor(rnd() * 5)], calorieMode: rnd() < 0.3 ? 'manual' : 'auto', calorieTarget: 1000 + Math.floor(rnd() * 2500) } };
    // the 7-day activity average (auto mode) must change the numbers identically on the web and the server
    if (rnd() < 0.6) { p.activityMode = rnd() < 0.7 ? 'auto' : 'manual'; p.autoActivity = { targetLevel: 'light', multiplier: rnd() < 0.1 ? 5 : Math.round((1.15 + rnd() * 0.5) * 1000) / 1000, windowDays: 7 }; }
    const day = { eaten: Math.floor(rnd() * 3500), workout: Math.floor(rnd() * 900), steps: Math.floor(rnd() * 600) };
    assert.equal(JSON.stringify([web.expectedEnergy(p), web.dayBalance(p, day), web.dailyTarget(p)]), JSON.stringify([server.expectedEnergy(p), server.dayBalance(p, day), server.dailyTarget(p)]));
  }
});

// ---- the workout calorie model (sessionKcal) must be the same code and the same numbers on the server, the website and the phone ----
const fs = require('fs');
const sk = require('./fixtures/session-kcal-fixtures.json');
const MODEL_START = '// ------------------------------------------------------------------------------------------------ one workout calorie model';
const modelBlock = (file) => { const t = fs.readFileSync(file, 'utf8'); const i = t.indexOf(MODEL_START); assert.ok(i > 0, `${file} has no workout calorie model`); return t.slice(i, t.indexOf('\nexport {', i) > 0 ? t.indexOf('\nexport {', i) : t.indexOf('\nmodule.exports', i)); };

test('workout calorie model: the SAME source text in the server, web and phone copies', () => {
  const srv = modelBlock(path.join(__dirname, '../lib/energy.js'));
  assert.equal(modelBlock(path.join(__dirname, '../../client/src/utils/energy.js')), srv);
  const phone = path.join(__dirname, '../../../MyDailyOSMobile/src/utils/energy.ts');           // only when the phone project sits next to the web one (the monorepo); tools/syncShared.mjs --check covers it otherwise
  if (fs.existsSync(phone)) assert.equal(modelBlock(phone), srv);
  const shared = path.join(__dirname, '../../repo-root-packages/shared/src/energy.js');
  if (fs.existsSync(shared)) assert.equal(modelBlock(shared), srv);
});

test('workout calorie model: web == server on the fixtures and on 3000 random workouts', async () => {
  const web = await import(pathToFileURL(path.join(__dirname, '../../client/src/utils/energy.js')).href);
  const same = (a, b, name) => assert.equal(JSON.stringify(a), JSON.stringify(b), name);
  for (const c of [sk.userSession, ...sk.cases]) same(web.sessionKcalParts(c), server.sessionKcalParts(c), c.name);
  assert.equal(server.sessionKcal(sk.userSession), sk.userSession.expect.total);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cats = ['Chest', 'Back', 'Legs', 'Core', 'Cardio', 'Full Body', ''], names = ['Bench Press', 'Biceps Curl', 'Plank', 'Farmer Carry', 'Kettlebell Swing', 'Treadmill Run', 'Walking', 'Cable Crunch', 'Goblet Squat', 'Jump Rope'], units = ['reps', 'sec', 'min'];
  for (let i = 0; i < 3000; i++) {
    const sets = Array.from({ length: Math.floor(rnd() * 14) }, () => { const unit = units[Math.floor(rnd() * 3)]; return { cat: cats[Math.floor(rnd() * cats.length)], name: names[Math.floor(rnd() * names.length)], unit, reps: Math.floor(rnd() * 40), ...(unit === 'min' && rnd() < 0.5 ? { pace: 3 + rnd() * 9, incline: Math.floor(rnd() * 12) } : {}) }; });
    const kit = () => Array.from({ length: Math.floor(rnd() * 4) }, () => ({ dose: ['30 sec', '1 min', '10 reps / side', '3 min'][Math.floor(rnd() * 4)], ...(rnd() < 0.7 ? { met: 1.5 + rnd() * 3 } : {}) }));
    const input = { sets, kg: rnd() < 0.05 ? 0 : 40 + rnd() * 90, countedMinutes: rnd() * 120, warm: kit(), cool: kit() };
    same(web.sessionKcalParts(input), server.sessionKcalParts(input), `random ${i}`);
    same(web.sessionKcal(input), server.sessionKcal(input), `random total ${i}`);
  }
});

test('planned day estimate: web == server on 2000 random plan days (and the kit table is the same)', async () => {
  const web = await import(pathToFileURL(path.join(__dirname, '../../client/src/utils/energy.js')).href);
  assert.deepEqual(web.KIT_MET, server.KIT_MET);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const units = ['reps', 'sec', 'min'], names = ['Bench Press', 'Plank', 'Treadmill Run', 'Biceps Curl', 'Walking', 'Farmer Carry'], reps = ['8-12', '10', '45', '20', '', '3x']; const ids = [...Object.keys(server.KIT_MET), 'typed-by-hand'];
  const kit = () => Array.from({ length: Math.floor(rnd() * 4) }, () => ({ id: ids[Math.floor(rnd() * ids.length)], dose: ['30 sec', '3 min', '10 / side', '1 min'][Math.floor(rnd() * 4)] }));
  for (let i = 0; i < 2000; i++) {
    const input = { main: Array.from({ length: Math.floor(rnd() * 8) }, () => ({ cat: ['Chest', 'Cardio', 'Core', ''][Math.floor(rnd() * 4)], name: names[Math.floor(rnd() * names.length)], unit: units[Math.floor(rnd() * 3)], sets: Math.floor(rnd() * 6), reps: reps[Math.floor(rnd() * reps.length)] })), warm: kit(), cool: kit(), kg: rnd() < 0.1 ? 0 : 45 + rnd() * 70 };
    assert.equal(JSON.stringify(web.plannedDayEstimate(input)), JSON.stringify(server.plannedDayEstimate(input)), `random ${i}`);
  }
});
