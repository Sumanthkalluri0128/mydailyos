const { withGoalEffects, withTargetDirection } = require('../lib/weightGoal');
const express = require('express');
const Profile = require('../models/Profile');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { refreshStoredTarget } = require('../lib/profileEnergy');
const { refreshMeasuredTdee } = require('../lib/measuredMaintenance');
const { trackDietStart } = require('../lib/dietStart');
const { refreshAutoActivity } = require('../lib/dailyCoachData');
const CoachState = require('../models/CoachState');
const { markDailyDirty, markForecastStale } = require('../lib/coachDirty');
const { endBreak, breakExpired } = require('../lib/planState');
const { todayUtc } = require('../lib/dates');
const { diffTargets } = require('../lib/simpleGoals');
const { resolveTargets, ageFromDob } = require('../lib/energy');
const { profileWithViews } = require('../lib/progressView');
const { weightPoints } = require('../lib/weightData');
const { loadProfileView } = require('../lib/profileLoad');
const { addDays } = require('../lib/dates');
const { clampFilter } = require('../lib/analysisWindow');
const { WEIGHT_MIN_KG, WEIGHT_MAX_KG } = require('../lib/weightRange');
const { saveWeighIn, hasWeighIn } = require('../lib/weighIn');
const { scalesOf } = require('../lib/weightData');
const recentWeights = (uid, profile) => weightPoints(uid, clampFilter(profile, { date: { $gte: addDays(todayUtc(), -400) } }));   // fresh start: no weigh-in before the reset day

const router = express.Router();
router.use(requireAuth);

const ACTIVITY = ['sedentary', 'light', 'moderate', 'very_active', 'extra_active'];

function parseUpdate(body = {}) {
  const set = {};
  if (body.name !== undefined) set.name = v.string(body.name, 'name', { max: 100 });
  if (body.age !== undefined) set.age = v.nullableNumber(body.age, 'age', { min: 1, max: 120 });
  // Date of birth wins over a typed age: the age is worked out from it.
  if (body.dateOfBirth !== undefined) {
    if (body.dateOfBirth === '' || body.dateOfBirth === null) set.dateOfBirth = '';
    else {
      const dob = v.date(body.dateOfBirth, 'dateOfBirth');
      const age = ageFromDob(dob);
      if (age === null || age < 1 || age > 120) throw new HttpError(400, 'Please enter a real date of birth');
      set.dateOfBirth = dob;
      set.age = age;
    }
  }
  if (body.sex !== undefined) set.sex = v.oneOf(body.sex, 'sex', ['male', 'female', 'other', ''], '');
  if (body.heightCm !== undefined) set.heightCm = v.nullableNumber(body.heightCm, 'heightCm', { min: 50, max: 250 });
  if (body.currentWeightKg !== undefined) set.currentWeightKg = v.nullableNumber(body.currentWeightKg, 'currentWeightKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG });
  if (body.activityLevel !== undefined) set.activityLevel = v.oneOf(body.activityLevel, 'activityLevel', ACTIVITY);
  if (body.activityMode !== undefined) set.activityMode = v.oneOf(body.activityMode, 'activityMode', ['auto', 'manual']);
  if (body.onboarded !== undefined) set.onboarded = v.bool(body.onboarded, 'onboarded');

  const g = body.goals;
  if (g && typeof g === 'object') {
    if (g.calorieTarget !== undefined) set['goals.calorieTarget'] = v.number(g.calorieTarget, 'calorieTarget', { min: 500, max: 20000 });
    if (g.calorieMode !== undefined) set['goals.calorieMode'] = v.oneOf(g.calorieMode, 'calorieMode', ['auto', 'manual']);
    if (g.calorieFloor !== undefined) set['goals.calorieFloor'] = v.nullableNumber(g.calorieFloor, 'calorieFloor', { min: 1000, max: 3000 }); // empty = the default floor
    if (g.proteinTarget !== undefined) set['goals.proteinTarget'] = v.nullableNumber(g.proteinTarget, 'proteinTarget', { min: 1, max: 1000 }); // empty = automatic from your weight and body goal
    if (g.waterTargetMl !== undefined) set['goals.waterTargetMl'] = v.number(g.waterTargetMl, 'waterTargetMl', { min: 250, max: 20000 });
    if (g.stepsTarget !== undefined) set['goals.stepsTarget'] = v.number(g.stepsTarget, 'stepsTarget', { min: 1, max: 200000 });
    if (g.exerciseMinutesTarget !== undefined) set['goals.exerciseMinutesTarget'] = v.number(g.exerciseMinutesTarget, 'exerciseMinutesTarget', { min: 1, max: 1440 });
    if (g.bodyType !== undefined) set['goals.bodyType'] = v.oneOf(g.bodyType, 'bodyType', ['', 'lean', 'athletic', 'muscular', 'balanced'], '');
    if (g.coachAuto !== undefined) { set['goals.coachAuto'] = v.oneOf(g.coachAuto, 'coachAuto', ['off', 'safe'], 'safe'); set['goals.coachAutoChosen'] = true; } // the switch was touched: from now on it means what it says
    if (g.weeklyPaceKg !== undefined) set['goals.weeklyPaceKg'] = v.number(g.weeklyPaceKg, 'weeklyPaceKg', { min: 0.1, max: 1 });
    if (g.targetWeightKg !== undefined) set['goals.targetWeightKg'] = v.nullableNumber(g.targetWeightKg, 'targetWeightKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG });
    if (g.phase !== undefined) set['goals.phase'] = v.oneOf(g.phase, 'phase', ['', 'lean', 'bulk'], '');
    // A goal weight typed on any screen is the person's own: the Body plan must keep it instead of its estimate.
    if (g.targetWeightKg !== undefined) set['goals.customTargetWeightKg'] = set['goals.targetWeightKg'];
    // Choosing a goal weight, or removing the body goal, ends Build mode.
    if (set['goals.targetWeightKg'] > 0 || set['goals.bodyType'] === '') set['goals.buildMode'] = false;
  }
  const u = body.units;
  if (u && typeof u === 'object') {
    if (u.weight !== undefined) set['units.weight'] = v.oneOf(u.weight, 'units.weight', ['kg', 'lb']);
    if (u.energy !== undefined) set['units.energy'] = v.oneOf(u.energy, 'units.energy', ['kcal', 'kJ']);
    if (u.volume !== undefined) set['units.volume'] = v.oneOf(u.volume, 'units.volume', ['ml', 'oz']);
  }
  if (body.safety && typeof body.safety === 'object' && body.safety.hideNumbers !== undefined) set['safety.hideNumbers'] = v.bool(body.safety.hideNumbers, 'safety.hideNumbers');
  const nf = body.notify;
  if (nf && typeof nf === 'object' && nf.weeklyEmail !== undefined) set['notify.weeklyEmail'] = v.bool(nf.weeklyEmail, 'notify.weeklyEmail');
  if (nf && typeof nf === 'object' && nf.backupEmail !== undefined) set['notify.backupEmail'] = v.bool(nf.backupEmail, 'notify.backupEmail');
  return set;
}

router.get('/', wrap(async (req, res) => {
  res.json({ success: true, profile: await loadProfileView(req.user.id, req.query?.today) });
}));

router.patch('/', wrap(async (req, res) => {
  const set = parseUpdate(req.body);
  // Weight has one source of truth, the WeightLog. A weight sent here counts only as the FIRST one (no weigh-in yet), and then becomes today's
  // weigh-in too. With any weigh-in it is ignored, so a form loaded earlier can never put an old weight back. An empty value never clears it.
  let firstKg = 0;
  if (set.currentWeightKg !== undefined) {
    if (set.currentWeightKg !== null && !(await hasWeighIn(req.user.id))) firstKg = set.currentWeightKg;
    else delete set.currentWeightKg;
  }
  // Keep a short history of target changes (shown as one calm line and under Targets).
  const before = Object.keys(set).some((k) => k.startsWith('goals.')) ? await Profile.findOne({ userId: req.user.id }).select('goals plan dietStartedOn').lean() : null;
  const history = before ? diffTargets(before.goals || {}, set, req.body?.today || todayUtc(), 'you asked for it') : [];
  // A protein number equal to what the plan would give anyway is not an override: store it as automatic (null), so it keeps following
  // weight and body goal and Home, My Plan and the phone can never drift apart because of a stale pinned number.
  if (typeof set['goals.proteinTarget'] === 'number') {
    try {
      const full = await Profile.findOne({ userId: req.user.id }).lean();
      const merged = { ...(full || {}), goals: { ...((full || {}).goals || {}) } };
      for (const [k, val] of Object.entries(set)) if (k.startsWith('goals.')) merged.goals[k.slice(6)] = val;
      for (const k of ['age', 'heightCm', 'currentWeightKg', 'sex', 'activityLevel']) if (set[k] !== undefined) merged[k] = set[k];
      const T = resolveTargets({ ...merged, goals: { ...merged.goals, proteinTarget: null } });
      if (T.ready && Math.abs(T.macros.protein - set['goals.proteinTarget']) <= 1) set['goals.proteinTarget'] = null;
    } catch (_) { /* keep the number as typed */ }
  }
  // A new goal weight on the other side of today's weight changes lean <-> bulk with it, unless the request says which.
  const newTarget = set['goals.targetWeightKg'];
  if (newTarget > 0 && set['goals.phase'] === undefined) {
    const cur = await Profile.findOne({ userId: req.user.id }).select('currentWeightKg goals.phase').lean();
    const w = Number(cur?.currentWeightKg);
    if (cur?.goals?.phase && w > 0 && Math.abs(newTarget - w) >= 0.4) set['goals.phase'] = newTarget < w ? 'lean' : 'bulk';
  }
  if (newTarget > 0) {
    const cur = await Profile.findOne({ userId: req.user.id }).select('currentWeightKg goals.targetWeightKg').lean();
    // A form that sends the same target back must not re-judge it against a newer weight.
    if (Number(cur?.goals?.targetWeightKg) !== newTarget) withTargetDirection(set, cur?.currentWeightKg || set.currentWeightKg || firstKg);
  }
  if (set.age !== undefined) set.ageSetAt = todayUtc(); // the age advances by itself from the day it was saved
  const firstDate = firstKg ? (req.body?.today ? v.date(req.body.today, 'today') : todayUtc()) : '';
  withGoalEffects(set);
  const update = { $set: set };
  if (history.length) update.$push = { targetHistory: { $each: history, $slice: -50 } };
  const profile = await Profile.findOneAndUpdate(
    { userId: req.user.id },
    update,
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  );
  if (firstKg) {
    const cur = await scalesOf(req.user.id);
    await saveWeighIn(req.user.id, { date: firstDate, weightKg: firstKg, scaleId: cur.referenceId }, cur);
  }
  if ('goals.targetWeightKg' in set) await trackDietStart(req.user.id, before, req.body?.today ? v.date(req.body.today, 'today') : todayUtc());
  if ('goals.targetWeightKg' in set || 'goals.weeklyPaceKg' in set) await markForecastStale(CoachState, req.user.id);
  await markDailyDirty(CoachState, req.user.id);   // new goals / body numbers: today's daily decision is re-worked on the next look
  // In auto mode the saved calorie goal mirrors the plan, so exports and other readers never see a stale number.
  const saved = (await refreshStoredTarget(Profile, profile)) || profile;
  res.json({ success: true, profile: profileWithViews(saved, await recentWeights(req.user.id, saved)) });
}));

module.exports = router;
module.exports.parseUpdate = parseUpdate;
