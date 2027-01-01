// "Fresh start": resets everything DERIVED (analysis, predictions, targets, plan, coach state, goals' visibility, XP and badges) and
// leaves every log untouched. After it, every analysis ignores the days before the reset day (lib/analysisWindow.js).
// One idempotent operation: running it again with the same day changes nothing more. There is no undo.
const mongoose = require('mongoose');
const Profile = require('../models/Profile');
const CoachState = require('../models/CoachState');
const Goal = require('../models/Goal');
const WorkoutPlanItem = require('../models/WorkoutPlanItem');
const MealPlan = require('../models/MealPlan');
const TrainingProgram = require('../models/TrainingProgram');
const { latestWeightKg } = require('./weightData');
const { refreshStoredTarget } = require('./profileEnergy');
const { markDailyDirty } = require('./coachDirty');
const { analysisFromOf } = require('./analysisWindow');
const userCache = require('./userCache');

// Log collections that are never touched (their row counts are returned so the client can show what stayed).
const KEPT_LOGS = ['FoodLog', 'ActivityLog', 'WaterLog', 'WeightLog', 'HealthLog', 'HabitLog', 'Task', 'LiftEntry', 'BodyPlanSession'];
// What the profile keeps (shown in the summary).
const KEPT_PROFILE = ['age', 'sex', 'heightCm', 'currentWeightKg', 'activityLevel', 'activityMode', 'units', 'calorieFloor', 'stepsTarget', 'waterTargetMl', 'exerciseMinutesTarget', 'weightScales (names, offsets, mode)', 'referenceScaleId', 'training preferences', 'notify', 'safety', 'tour', 'onboarded'];

const INACTIVE_PLAN = {
  'plan.active': false, 'plan.startKg': null, 'plan.startDate': '', 'plan.byDate': '',
  'plan.focus': [], 'plan.rewards': [], 'plan.events': [], 'plan.breakUntil': '', 'plan.breakPrev': { mode: '', target: null }, 'plan.lastBreakEnd': '',
};

const COACH_DEFAULTS = {
  weekly: null, daily: null, exp: null, expHistory: [], expPaused: false, learn: {}, changelog: [], autoUndo: null, gymToday: null,
  rough: { date: '' }, roughDates: [],
  event: { kind: '', from: '', to: '', label: '' }, dietBreak: { kind: '', from: '', to: '' },
  'treat.entries': [],
};

async function freshStart(uid, today) {
  const before = await Profile.findOne({ userId: uid });
  if (!before) return null;
  // Never move the reset day backwards (a phone with a wrong clock must not bring old days back into the analysis).
  const prev = analysisFromOf(before);
  const day = prev && prev > today ? prev : today;

  const scales = (before.weightScales || []).map((s) => ({ ...(s.toObject ? s.toObject() : s), learnedKg: null, samples: 0 }));
  const latestKg = await latestWeightKg(uid);
  const set = {
    analysisFrom: day, ...INACTIVE_PLAN,
    'goals.targetWeightKg': null, 'goals.customTargetWeightKg': null, 'goals.phase': '', 'goals.targetDirection': '', 'goals.targetMeasures': null, 'goals.weeklyPaceKg': 0.5, 'goals.proteinTarget': null, 'goals.calorieMode': 'auto', 'goals.bodyPlanStartedOn': '', 'goals.bodyType': '', 'goals.buildMode': false,
    measuredTdee: null, dietStartedOn: '', autoActivity: null, journey: { xpFloor: 0, earnedAt: {} }, targetHistory: [], weightScales: scales,
  };
  if (latestKg && latestKg > 0 && Number(before.currentWeightKg) !== latestKg) set.currentWeightKg = latestKg;
  const wasPlan = !!(before.plan && before.plan.active);
  const targetHistoryCleared = (before.targetHistory || []).length;
  let profile = await Profile.findOneAndUpdate({ userId: uid }, { $set: set }, { new: true, runValidators: true });

  const coach = await CoachState.updateOne({ userId: uid }, { $set: COACH_DEFAULTS });
  const goals = await Goal.updateMany({ userId: uid, archivedAt: null }, { $set: { archivedAt: new Date() } });
  const planItems = await WorkoutPlanItem.deleteMany({ userId: uid, date: { $gte: day }, status: { $ne: 'done' } });   // a workout already ticked off is a record, not a plan
  const meals = await MealPlan.deleteMany({ userId: uid, date: { $gte: day }, logged: false });
  const program = await TrainingProgram.deleteMany({ userId: uid });

  // The stored calorie target follows the plan again; Home / Coach rework today on the next look; the other device refreshes.
  profile = (await refreshStoredTarget(Profile, profile)) || profile;
  await markDailyDirty(CoachState, uid);
  userCache.bump(uid);

  const oid = new mongoose.Types.ObjectId(String(uid));
  const kept = {};
  for (const name of KEPT_LOGS) kept[name] = await require(`../models/${name}`).countDocuments({ userId: oid });
  return {
    analysisFrom: day,
    reset: {
      plan: wasPlan ? 'cleared' : 'already empty', targets: 'back to automatic', predictions: 'cleared', coach: coach.matchedCount ? 'reset' : 'nothing to reset', xpAndBadges: 'cleared',
      goalsArchived: goals.modifiedCount || 0, targetHistoryCleared, plannedWorkoutsRemoved: planItems.deletedCount || 0, plannedMealsRemoved: meals.deletedCount || 0, trainingProgramRemoved: program.deletedCount || 0,
    },
    kept: { logs: kept, goalsArchivedTotal: await Goal.countDocuments({ userId: oid, archivedAt: { $ne: null } }), profile: KEPT_PROFILE },
    profile: profile && profile.toObject ? profile.toObject() : profile,
  };
}

module.exports = { freshStart, KEPT_LOGS };
