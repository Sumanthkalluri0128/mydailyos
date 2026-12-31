// A coach offer must say exactly what applying it does. Every offer here is applied through the real apply code
// (routes/coachRoutes.applyChange) on an in-memory profile, and the plan's target afterwards must equal the offered one.
const test = require('node:test');
const assert = require('node:assert');
const Profile = require('../models/Profile');
const E = require('../lib/energy');
const { weeklyDecision, calorieChange } = require('../lib/weeklyDecision');
const { calorieChangeGain } = require('../lib/coachGain');
const { addDays } = require('../lib/dates');
const routes = require('../routes/coachRoutes');

const TODAY = '2026-03-20';
const clone = (x) => JSON.parse(JSON.stringify(x));
let DB = null;
Profile.findOne = () => ({ lean: async () => clone(DB) });
Profile.findOneAndUpdate = async (q, { $set }) => {
  for (const [path, value] of Object.entries($set)) {
    const keys = path.split('.'); const last = keys.pop();
    let o = DB; for (const k of keys) { o[k] = o[k] || {}; o = o[k]; }
    o[last] = value;
  }
  return clone(DB);
};

const person = (over = {}, goals = {}) => ({ sex: 'male', age: 30, heightCm: 175, activityLevel: 'light', currentWeightKg: 71, ...over, goals: { targetWeightKg: 70, ...goals } });
const newState = () => ({ weekly: null, changelog: [], markModified() {} });
/** Applies `apply` with the real code and returns the target the person then sees. */
async function applied(profile, apply, action) {
  DB = clone(profile);
  await routes.applyChange({ uid: 'u', st: newState(), today: TODAY, dec: { action, headline: 'x', apply, metrics: {} } });
  return E.expectedEnergy(DB).calorieTarget;
}
const offerOf = (profile, delta) => {
  const e = E.expectedEnergy(profile);
  const fn = e.direction === 'lose' ? calorieChange : calorieChangeGain;
  return { e, apply: fn(e, e.calorieTarget, E.calorieFloorOf(profile), delta, profile) };
};

test('reproduction: a -100 offer near the goal is not made (it used to raise the target)', () => {
  const p = person();
  assert.equal(E.expectedEnergy(p).calorieTarget, 1980);
  assert.equal(offerOf(p, -100).apply, null);
});
test('reproduction: a +150 offer above the safe gain pace is not made (it used to change nothing)', () => {
  const p = person({ currentWeightKg: 65 }, { targetWeightKg: 75, weeklyPaceKg: 0.4 });
  assert.equal(E.expectedEnergy(p).calorieTarget, 2560);
  assert.equal(offerOf(p, +150).apply, null);
});

test('sweep: every calorie offer equals the applied target, moves the right way and is within 30 kcal of the message', async () => {
  const bad = []; let offers = 0; const seen = { lose: 0, gain: 0 };
  for (const sex of ['male', 'female']) for (const heightCm of [155, 175, 190]) for (const w of [48, 55, 65, 71, 82, 95, 120]) for (const activityLevel of ['sedentary', 'light', 'very_active']) {
    for (const away of [0.5, 0.8, 1, 1.4, 1.5, 3, 10, 30]) for (const pace of [0.1, 0.25, 0.4, 0.5, 0.75, 1]) for (const dir of [-1, 1]) for (const mode of ['auto', 'manual']) {
      const goals = { targetWeightKg: w + dir * away, weeklyPaceKg: pace };
      const p = person({ sex, heightCm, activityLevel, currentWeightKg: w }, goals);
      if (mode === 'manual') Object.assign(p.goals, { calorieMode: 'manual', calorieTarget: E.expectedEnergy(p).autoTarget });
      const direction = E.expectedEnergy(p).direction;
      if (direction === 'maintain') continue;
      for (const delta of direction === 'lose' ? [-100, +100] : [-100, +150]) {
        const { e, apply } = offerOf(p, delta);
        if (!apply) continue;
        offers += 1; seen[direction] += 1;
        const action = direction === 'lose' ? (delta < 0 ? 'LADDER_CUT' : 'TOO_FAST_RAISE') : (delta < 0 ? 'GAIN_TOO_FAST' : 'LADDER_RAISE');
        const got = await applied(p, apply, action).catch((err) => err.message);
        const moved = got - e.calorieTarget;
        if (got !== apply.calorieTarget || Math.sign(moved) !== Math.sign(delta) || Math.abs(moved - delta) > 30) bad.push({ sex, heightCm, w, activityLevel, away, pace, dir, mode, delta, offered: apply.calorieTarget, got });
      }
    }
  }
  assert.ok(seen.lose > 500 && seen.gain > 200, `too few offers to prove anything: ${JSON.stringify(seen)}`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${offers} offers were wrong`);
});

test('sweep: with a goal plan on, ease-pace and raise-pace offers equal the applied target', async () => {
  const bad = []; let taper = 0, raise = 0;
  for (const sex of ['male', 'female']) for (const w of [52, 65, 71, 82, 95, 120]) for (const activityLevel of ['sedentary', 'light', 'very_active']) {
    for (const away of [0.6, 1, 1.4, 2, 3, 4, 5, 10, 20]) for (const pace of [0.25, 0.5, 0.75, 1]) for (const mode of ['auto', 'manual']) {
      const p = person({ sex, activityLevel, currentWeightKg: w }, { targetWeightKg: w - away, weeklyPaceKg: pace });
      p.plan = { active: true, startKg: w + 5, startDate: '2026-01-01', byDate: '2026-06-01' };
      if (mode === 'manual') Object.assign(p.goals, { calorieMode: 'manual', calorieTarget: E.expectedEnergy(p).autoTarget });
      const e = E.expectedEnergy(p);
      if (e.direction !== 'lose') continue;
      const st = { weekly: {} };
      const forecast = { direction: 'lose', remainingKg: away, atCurrent: { date: '2026-12-01', weeks: 37 }, atPlan: { date: '2026-06-01', weeks: 10 } };
      const decision = { action: 'ON_TRACK', metrics: { adherence: 0.95 }, forecast };
      const t = routes.taperFor({ profile: p, st, decision, today: TODAY });
      const o = routes.offerFor({ profile: p, st, decision, today: TODAY });
      for (const [opt, sign, action] of [[t, +1, 'EASE_PACE'], [o && o.pace, -1, 'RAISE_PACE']]) {
        if (!opt) continue;
        if (sign > 0) taper += 1; else raise += 1;
        const got = await applied(p, opt.apply, action).catch((err) => err.message);
        const moved = got - e.calorieTarget;
        const says = sign > 0 ? opt.kcalMore : opt.perDayLess;           // the number the card prints
        if (got !== opt.kcal || got !== opt.apply.calorieTarget || Math.sign(moved) !== sign || Math.abs(moved) !== says) bad.push({ sex, w, activityLevel, away, pace, mode, action, offered: opt.kcal, says, got });
      }
    }
  }
  assert.ok(taper > 50 && raise > 50, `too few offers to prove anything: taper ${taper}, raise ${raise}`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} offers were wrong`);
});

test('apply refuses a suggestion saved before this fix, and leaves the profile alone', async () => {
  const p = person();
  const old = { type: 'pace', weeklyPaceKg: 0.35, from: 0.5, calorieTarget: 1880 };
  await assert.rejects(applied(p, old, 'LADDER_CUT'), (err) => err.status === 409);
  assert.equal(E.expectedEnergy(DB).calorieTarget, 1980);
  assert.equal(DB.goals.weeklyPaceKg, undefined);
});

const history = (w0, perDay) => Array.from({ length: 35 }, (_, i) => ({ date: addDays(TODAY, i - 34), calories: 2000, steps: 11000, exerciseMinutes: 0, caloriesBurned: 0, weighIn: true, weightKg: Math.round((w0 + perDay * (34 - i)) * 100) / 100 }));
test('weekly coach: when the change cannot be made it says so, offers no button and does not promise the calories', () => {
  // losing far too fast, 1 kg from the goal: the +100 cannot be delivered by the plan
  const d = weeklyDecision({ profile: person(), days: history(71, 0.2), today: TODAY });
  assert.equal(d.action, 'TOO_FAST_RAISE');
  assert.equal(d.apply, null);
  assert.match(d.messages.join(' '), /target stays 1980 kcal/);
});
test('weekly coach: a cut blocked by the near-goal easing is explained, not called the lowest safe plan', () => {
  const d = weeklyDecision({ profile: person(), days: history(71, 0), today: TODAY, state: { slowWeeks: 3, level: 2 } });
  assert.equal(d.apply, null);
  assert.equal(d.action, 'CUT_NOT_AVAILABLE');
  assert.doesNotMatch(d.messages.join(' '), /cannot safely go lower/);
  assert.equal(d.state.level, 3, 'the ladder still moves on');
});

test('behind plan near the goal: no pace button, a date option stays and the card says why', () => {
  const p = person({ currentWeightKg: 71 }, { targetWeightKg: 70, weeklyPaceKg: 0.25 });
  p.plan = { active: true, startKg: 76, startDate: '2026-01-01', byDate: '2026-04-01' };
  const forecast = { direction: 'lose', remainingKg: 1, atCurrent: { date: '2026-09-01', weeks: 24 }, atPlan: { date: '2026-04-01', weeks: 4 } };
  const o = routes.offerFor({ profile: p, st: { weekly: {} }, decision: { action: 'ON_TRACK', metrics: { adherence: 0.95 }, forecast }, today: TODAY });
  assert.ok(o.date);
  assert.equal(o.pace, null);
  assert.equal(o.paceBlocked, 'plan');
});
