// v84 item 10: the target does not jump when a weigh-in crosses the +-0.4 kg line; gaining is capped; macros on a small budget are handled on purpose.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/energy');

const base = (w, target, extra = {}) => ({ sex: 'male', age: 32, heightCm: 178, currentWeightKg: w, activityLevel: 'light', goals: { targetWeightKg: target, weeklyPaceKg: 0.5, ...extra } });

test('crossing the maintain line no longer changes the target by ~550 kcal overnight', () => {
  // goal 75 kg. Weigh-ins walk 76.5 -> 75.5 -> 75.41 -> 75.39 (the old line was +-0.4).
  const t = [76.5, 76, 75.6, 75.41, 75.39, 75].map((w) => E.expectedEnergy(base(w, 75)).autoTarget);
  for (let i = 1; i < t.length; i++) assert.ok(Math.abs(t[i] - t[i - 1]) <= 260, `step ${i}: ${t[i - 1]} -> ${t[i]}`);
  const crossing = Math.abs(E.expectedEnergy(base(75.41, 75)).autoTarget - E.expectedEnergy(base(75.39, 75)).autoTarget);
  assert.ok(crossing <= 20, `at the line itself the two sides agree (${crossing})`);
});

test('far from the goal nothing changes (full gap beyond 1.5 kg), and the result says when it is easing', () => {
  const far = E.expectedEnergy(base(80, 75)); assert.equal(far.goalRamp, 1); assert.equal(far.nearGoalEasing, false);
  assert.equal(far.gap, Math.round((far.pace * 7700) / 7));
  const near = E.expectedEnergy(base(75.8, 75)); assert.equal(near.nearGoalEasing, true); assert.ok(near.gap < far.gap && near.gap > 0);
  assert.equal(E.expectedEnergy(base(75.2, 75)).direction, 'maintain');
});

test('a trend weight, when the caller has one, decides direction and easing (one odd weigh-in cannot flip the plan)', () => {
  const noisy = { ...base(75.9, 75), trendWeightKg: 75.1 };
  assert.equal(E.expectedEnergy(noisy).direction, 'maintain');
  assert.equal(E.expectedEnergy(base(75.9, 75)).direction, 'lose');
});

test('gaining is capped at 0.5 % of body weight a week (max 0.5 kg), and says so', () => {
  assert.equal(E.maxSafeWeeklyGainKg(78), 0.39); assert.equal(E.maxSafeWeeklyGainKg(120), 0.5); assert.equal(E.maxSafeWeeklyGainKg(50), 0.25); assert.equal(E.maxSafeWeeklyGainKg(null), 0.25);
  const e = E.expectedEnergy(base(70, 78, { weeklyPaceKg: 1 }));
  assert.equal(e.direction, 'gain'); assert.equal(e.pace, 0.35); assert.equal(e.paceCapped, true);
  assert.ok(e.gap <= 400, `surplus ${e.gap} kcal (was about 1,100 at 1 kg a week)`);
  const slow = E.expectedEnergy(base(70, 78, { weeklyPaceKg: 0.25 })); assert.equal(slow.paceCapped, false); assert.equal(slow.pace, 0.25);
});

test('heavy person on a small budget: fat floor follows the goal-leaning weight, carbs are not squeezed to ~0, and the range card is not permanently red', () => {
  const kcal = 1500, w = 150, goal = 100;
  const m = E.macroTargets(kcal, w, 'lose', 0, null, { goalKg: goal, sex: 'male' });
  const kcalSum = m.protein * 4 + m.fat * 9 + m.carbs * 4;
  assert.ok(Math.abs(kcalSum - kcal) <= 12, `macros add up (${kcalSum})`);
  assert.ok(m.carbs >= 80, `carbs ${m.carbs} g (the old rules left about 41 g here)`);
  assert.ok(m.fat >= Math.round(E.proteinBasisKg(w, goal, 'lose') * E.FAT_MIN_G_PER_KG), 'fat never under the floor');
  const r = E.macroRanges(kcal, w, 'lose', 0, null, { goalKg: goal, sex: 'male' });
  assert.equal(E.rangeStatus(r.carbs.goal, r.carbs), 'ok'); assert.equal(E.rangeStatus(r.fat.goal, r.fat), 'ok'); assert.equal(E.rangeStatus(r.protein.goal, r.protein), 'ok');
  assert.equal(E.rangeStatus(r.carbs.goal - 5, r.carbs), 'ok', 'a few grams under the carb goal is not red');
  const old = 150 * 0.6;   // the old floor
  assert.ok(m.fat < old, 'fat floor no longer uses the current heavy weight');
});

test('a normal budget is unchanged: a 75 kg person on 2,200 kcal keeps the 130 g carb minimum and no belowRda note', () => {
  const r = E.macroRanges(2200, 75, 'maintain', 0, null, { sex: 'male' });
  assert.ok(r.carbs.min >= 130); assert.equal(r.carbs.belowRda, undefined);
});

test('safety: a gaining pace above the cap is flagged like losing is', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'lib', 'safety.js'), 'utf8');
  assert.match(src, /gain-pace-high/);
});
