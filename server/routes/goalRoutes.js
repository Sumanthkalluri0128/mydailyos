// Goals & journey: the person's own short / long-term goals plus XP, daily quests, weekly missions and milestones.
const { withGoalEffects, withTargetDirection, goalsWithTarget } = require('../lib/weightGoal');
const { isValidWeightKg, WEIGHT_RANGE_TEXT } = require('../lib/weightRange');
const express = require('express');
const Goal = require('../models/Goal');
const Profile = require('../models/Profile');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { loadJourney } = require('../lib/journeyData');
const { loadSimple } = require('../lib/simpleData');
const { checkTargetChange, diffTargets } = require('../lib/simpleGoals');
const CoachState = require('../models/CoachState');
const { markDailyDirty, markForecastStale } = require('../lib/coachDirty');
const { refreshStoredTarget } = require('../lib/profileEnergy');
const { GOAL_METRICS } = require('../lib/journey');
const { todayUtc } = require('../lib/dates');
const { trackDietStart } = require('../lib/dietStart');

const { s, body } = require('../lib/schema');
const { createUnlessSame } = require('../lib/idempotent');
const router = express.Router();
router.use(requireAuth);

const METRICS = Object.keys(GOAL_METRICS);

function parseGoal(body = {}, today, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('title')) out.title = v.string(body.title, 'title', { max: 120, required: true });
  if (!partial || has('kind')) out.kind = v.oneOf(body.kind, 'kind', ['short', 'long'], 'short');
  if (!partial || has('metric')) out.metric = v.oneOf(body.metric, 'metric', METRICS, 'custom');
  if (partial ? has('target') : body.metric !== 'weight' || (has('target') && body.target !== '')) out.target = v.number(body.target, 'target', { min: 0.01, max: 10000000 });
  if (has('startValue') && body.startValue !== null && body.startValue !== '') out.startValue = v.number(body.startValue, 'startValue', { min: 1, max: 700 });
  if (has('manualValue')) out.manualValue = v.number(body.manualValue, 'manualValue', { min: 0, max: 10000000, required: false, def: 0 });
  if (!partial || has('unit')) out.unit = v.string(body.unit, 'unit', { max: 20 });
  if (!partial || has('startDate')) out.startDate = body.startDate ? v.date(body.startDate, 'startDate') : today;
  if (!partial || has('deadline')) out.deadline = body.deadline ? v.date(body.deadline, 'deadline') : '';
  if (has('note')) out.note = v.string(body.note, 'note', { max: 300 });
  if (has('done')) out.done = body.done === true;
  return out;
}

/** A weight goal's start and target are body weights: the shared range applies to them too. */
function checkWeightGoal(goal, changed) {
  if (goal.metric !== 'weight') return;
  for (const k of ['target', 'startValue']) if (changed[k] !== undefined && changed[k] !== null && !isValidWeightKg(changed[k])) throw new HttpError(400, WEIGHT_RANGE_TEXT);
}

// GET /api/goals/journey?today=YYYY-MM-DD — level, quests, missions, streak, weekly chapter, weight journey and my goals with live progress.
/** A goal weight typed on the Goals page is saved to the profile, the one place it lives (with the same history and refresh as a Profile edit). */
async function saveTargetWeight(uid, kg, today) {
  const before = await Profile.findOne({ userId: uid }).select('goals plan dietStartedOn currentWeightKg').lean();
  const set = withTargetDirection(withGoalEffects({ 'goals.targetWeightKg': kg, 'goals.customTargetWeightKg': kg, 'goals.phase': '' }), before?.currentWeightKg);
  const history = diffTargets(before?.goals || {}, set, today);
  const update = { $set: set };
  if (history.length) update.$push = { targetHistory: { $each: history, $slice: -50 } };
  const saved = await Profile.findOneAndUpdate({ userId: uid }, update, { new: true, upsert: true, setDefaultsOnInsert: true });
  await trackDietStart(uid, before, today || todayUtc());
  await markForecastStale(CoachState, uid);
  await markDailyDirty(CoachState, uid);
  try { await refreshStoredTarget(Profile, saved); } catch (_) { /* the goal is saved either way */ }
}
const withTarget = async (uid, goal) => goalsWithTarget([goal.toObject ? goal.toObject() : goal], await Profile.findOne({ userId: uid }).select('goals').lean())[0];

router.get('/journey', wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  const profile = await Profile.findOne({ userId: req.user.id }).select('goals').lean();
  res.json({ success: true, ...(await loadJourney(req.user.id, today)), goalWeightKg: profile?.goals?.targetWeightKg || null });
}));

// GET /api/goals/simple?today=  the whole simplified screen: one goal, today's quests, one level, weekly score, badge shelves, targets, recap.
router.get('/simple', wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  res.json({ success: true, ...(await loadSimple(req.user.id, today)) });
}));

// POST /api/goals/check-target { key, value }  runs the app's safety rules on a typed target before it is saved.
router.post('/check-target', body(s.object({ key: s.string({ max: 40 }), value: s.any({ maxJson: 200 }) })), wrap(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user.id }).lean();
  const floor = require('../lib/energy').calorieFloorOf(profile);
  res.json({ success: true, ...checkTargetChange(String(req.body?.key || ''), req.body?.value, { profile: profile || {}, floor }) });
}));

router.get('/', wrap(async (req, res) => {
  const [goals, profile] = await Promise.all([Goal.find({ userId: req.user.id, archivedAt: null }).sort({ done: 1, deadline: 1, createdAt: -1 }).lean(), Profile.findOne({ userId: req.user.id }).select('goals').lean()]);
  res.json({ success: true, goals: goalsWithTarget(goals, profile) });
}));

router.post('/', wrap(async (req, res) => {
  const today = req.body?.today ? v.date(req.body.today, 'today') : todayUtc();
  if ((await Goal.countDocuments({ userId: req.user.id, done: false, archivedAt: null })) >= 30) throw new HttpError(400, 'You can have up to 30 active goals — finish or delete one first');
  const data = parseGoal(req.body, today);
  checkWeightGoal(data, data);
  if (data.deadline && data.deadline < data.startDate) throw new HttpError(400, 'The deadline must be after the start date');
  if (data.metric === 'weight' && !data.startValue) {
    const profile = await Profile.findOne({ userId: req.user.id }).select('currentWeightKg').lean();
    data.startValue = profile?.currentWeightKg || null;
    if (!data.startValue) throw new HttpError(400, 'Add your current weight first so we can measure progress');
  }
  const typed = data.metric === 'weight' ? data.target : undefined;
  if (data.metric === 'weight') {
    delete data.target;
    if (typed === undefined && !(await Profile.findOne({ userId: req.user.id }).select('goals').lean())?.goals?.targetWeightKg) throw new HttpError(400, 'Enter your goal weight');
  }
  const { doc: goal, duplicate } = await createUnlessSame(Goal, req.user.id, data, 'title');
  if (typed !== undefined && !duplicate) await saveTargetWeight(req.user.id, typed, today);
  res.status(duplicate ? 200 : 201).json({ success: true, goal: await withTarget(req.user.id, goal), duplicate });
}));

router.patch('/:id', wrap(async (req, res) => {
  const today = req.body?.today ? v.date(req.body.today, 'today') : todayUtc();
  const goal = await Goal.findOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!goal) throw new HttpError(404, 'Goal not found');
  const data = parseGoal(req.body, today, { partial: true });
  Object.assign(goal, data);
  checkWeightGoal(goal, data);
  if (data.done === true && !goal.doneAt) goal.doneAt = today;
  if (data.done === false) goal.doneAt = '';
  if (goal.deadline && goal.deadline < goal.startDate) throw new HttpError(400, 'The deadline must be after the start date');
  const typed = goal.metric === 'weight' ? data.target : undefined;
  if (goal.metric === 'weight') goal.target = undefined;
  await goal.save();
  if (typed !== undefined) await saveTargetWeight(req.user.id, typed, today);
  res.json({ success: true, goal: await withTarget(req.user.id, goal) });
}));

router.delete('/:id', wrap(async (req, res) => {
  const r = await Goal.deleteOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!r.deletedCount) throw new HttpError(404, 'Goal not found');
  res.json({ success: true });
}));

module.exports = router;
