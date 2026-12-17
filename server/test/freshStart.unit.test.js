// Fresh start without a database: the models' query methods are stubbed, so this checks exactly WHAT is written and WHAT is never touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Profile = require('../models/Profile');
const CoachState = require('../models/CoachState');
const Goal = require('../models/Goal');
const WorkoutPlanItem = require('../models/WorkoutPlanItem');
const MealPlan = require('../models/MealPlan');
const TrainingProgram = require('../models/TrainingProgram');
const WeightLog = require('../models/WeightLog');
const touched = [];
const restore = [];
function stub(model, name, fn) { const orig = model[name]; model[name] = (...a) => { touched.push(`${model.modelName}.${name}`); return fn(...a); }; restore.push(() => { model[name] = orig; }); }
test.after(() => restore.forEach((r) => r()));

const uid = new mongoose.Types.ObjectId();
let profileSet = null;
const doc = { _id: new mongoose.Types.ObjectId(), analysisFrom: '', currentWeightKg: 90, plan: { active: true }, targetHistory: [1, 2], weightScales: [{ toObject: () => ({ id: 'main', name: 'Home', mode: 'auto', offsetKg: 0.3, learnedKg: 0.4, samples: 5 }) }] };

stub(Profile, 'findOne', () => Promise.resolve(doc));
stub(Profile, 'findOneAndUpdate', (q, u) => { if (u.$set) profileSet = u.$set; return Promise.resolve({ ...doc, goals: {}, toObject() { return this; } }); });
stub(CoachState, 'updateOne', (q, u) => { stub.coach = stub.coach || u.$set; return Promise.resolve({ matchedCount: 1 }); });
stub(Goal, 'updateMany', (q, u) => { stub.goalQ = q; stub.goalU = u; return Promise.resolve({ modifiedCount: 3 }); });
stub(Goal, 'countDocuments', () => Promise.resolve(3));
stub(WorkoutPlanItem, 'deleteMany', (q) => { stub.wq = q; return Promise.resolve({ deletedCount: 2 }); });
stub(MealPlan, 'deleteMany', (q) => { stub.mq = q; return Promise.resolve({ deletedCount: 4 }); });
stub(TrainingProgram, 'deleteMany', () => Promise.resolve({ deletedCount: 1 }));
stub(WeightLog, 'findOne', () => ({ sort: () => ({ select: () => ({ lean: () => Promise.resolve({ date: '2026-12-12' }) }) }) }));
stub(WeightLog, 'find', () => ({ sort: () => ({ select: () => ({ lean: () => Promise.resolve([{ date: '2026-12-12', weightKg: 88.5 }]) }), lean: () => Promise.resolve([{ date: '2026-12-12', weightKg: 88.5, createdAt: 1 }]) }) }));
for (const n of ['FoodLog', 'ActivityLog', 'WaterLog', 'HealthLog', 'HabitLog', 'Task', 'LiftEntry', 'BodyPlanSession']) stub(require(`../models/${n}`), 'countDocuments', () => Promise.resolve(7));
stub(WeightLog, 'countDocuments', () => Promise.resolve(7));

test('freshStart writes exactly the reset fields, keeps the rest, never writes a log', async () => {
  const { freshStart } = require('../lib/freshStart');
  const out = await freshStart(uid, '2026-12-14');
  assert.equal(out.analysisFrom, '2026-12-14');
  const s = profileSet;
  assert.equal(s.analysisFrom, '2026-12-14');
  assert.deepEqual([s['plan.active'], s['plan.startKg'], s['goals.targetWeightKg'], s['plan.startDate'], s['plan.byDate']], [false, null, null, '', '']);
  assert.deepEqual([s['plan.focus'], s['plan.rewards'], s['plan.events']], [[], [], []]);
  assert.deepEqual([s['plan.breakUntil'], s['plan.lastBreakEnd']], ['', '']);
  assert.deepEqual([s['goals.targetWeightKg'], s['goals.weeklyPaceKg'], s['goals.proteinTarget'], s['goals.calorieMode'], s['goals.bodyPlanStartedOn'], s['goals.bodyType']], [null, 0.5, null, 'auto', '', '']);
  assert.deepEqual([s.measuredTdee, s.autoActivity, s.targetHistory], [null, null, []]);
  assert.deepEqual(s.journey, { xpFloor: 0, earnedAt: {} });
  assert.deepEqual(s.weightScales, [{ id: 'main', name: 'Home', mode: 'auto', offsetKg: 0.3, learnedKg: null, samples: 0 }]);
  assert.equal(s.currentWeightKg, 88.5, 'refreshed from the latest weigh-in');
  // kept: none of these keys may be in the write
  for (const k of ['age', 'sex', 'heightCm', 'activityLevel', 'activityMode', 'units', 'goals.calorieFloor', 'goals.stepsTarget', 'goals.waterTargetMl', 'goals.exerciseMinutesTarget', 'referenceScaleId', 'training', 'notify', 'safety', 'tour', 'onboarded']) assert.equal(k in s, false, `${k} must be kept`);
  // coach: reset keys only; tone, gentle, seenFeatures, showAll, cycle are not in the write
  for (const k of ['weekly', 'daily', 'exp', 'expHistory', 'learn', 'changelog', 'autoUndo', 'gymToday', 'rough', 'roughDates', 'event', 'dietBreak', 'treat.entries']) assert.equal(k in stub.coach, true, k);
  for (const k of ['tone', 'gentle', 'seenFeatures', 'showAll', 'cycle']) assert.equal(k in stub.coach, false, `${k} must be kept`);
  // goals archived not deleted; only future un-logged plan items deleted
  assert.deepEqual(stub.goalQ, { userId: uid, archivedAt: null });
  assert.ok(stub.goalU.$set.archivedAt instanceof Date);
  assert.deepEqual(stub.wq, { userId: uid, date: { $gte: '2026-12-14' }, status: { $ne: 'done' } });
  assert.deepEqual(stub.mq, { userId: uid, date: { $gte: '2026-12-14' }, logged: false });
  assert.deepEqual(out.reset, { ...out.reset, goalsArchived: 3, plannedWorkoutsRemoved: 2, plannedMealsRemoved: 4, trainingProgramRemoved: 1, targetHistoryCleared: 2 });
  assert.equal(out.kept.logs.FoodLog, 7);
  // nothing destructive was called on a log collection or on Goal
  const bad = touched.filter((t) => /^(FoodLog|ActivityLog|WaterLog|WeightLog|HealthLog|HabitLog|Task|LiftEntry|BodyPlanSession)\.(delete|update|insert|create|findOneAnd)/.test(t) || /^Goal\.delete/.test(t));
  assert.deepEqual(bad, []);
});

test('the reset day never moves backwards', async () => {
  const { freshStart } = require('../lib/freshStart');
  doc.analysisFrom = '2026-12-14';
  const out = await freshStart(uid, '2026-12-01');
  assert.equal(out.analysisFrom, '2026-12-14');
  assert.equal(profileSet.analysisFrom, '2026-12-14');
  doc.analysisFrom = '';
});
