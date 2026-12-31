// Data-access helpers shared by /progress, /account/export and the achievements/weekly endpoints.
const mongoose = require('mongoose');
const WeightLog = require('../models/WeightLog');
const DayMark = require('../models/DayMark');
const FoodLog = require('../models/FoodLog');
const ActivityLog = require('../models/ActivityLog');
const WaterLog = require('../models/WaterLog');
const { weightPoints, weightEntries } = require('./weightData');
const Task = require('../models/Task');
const HabitLog = require('../models/HabitLog');
const { enumerate } = require('./dates');
const { stepCalories, stepDistanceKm, stepsByDate, profileWeight, weightOnOrBefore } = require('./steps');
const { macroMismatch, stepOverlapKcal } = require('./energy');
const { analysisFromOf } = require('./analysisWindow');

const VISIBLE_TASK = { skipped: { $ne: true } };

const emptyDay = (date) => ({
  date,
  weightKg: null,
  weighIn: false,
  calories: 0,
  mealTypes: 0,        // how many different meals have food (lib/completeDay.js)
  complete: null,      // the "Day complete" tick: true / false, or null = never touched
  protein: 0,
  carbohydrates: 0,
  fat: 0,
  fiber: 0,
  sugar: 0,
  sodium: 0,
  waterMl: 0,
  exerciseMinutes: 0,
  overlapMinutes: 0,   // minutes of workouts whose calories come from the clock (no logged sets): the only ones that can overlap with steps (energy.stepOverlapKcal)
  caloriesBurned: 0,
  steps: 0,
  stepCalories: 0,
  tasksTotal: 0,
  tasksCompleted: 0,
  habitsCompleted: 0,
});

/** One row per calendar day between `from` and `to` (inclusive), aggregated across every log type. */
async function buildHistory(userId, from, to) {
  const dates = enumerate(from, to);
  const range = { $gte: from, $lte: to };
  const [stepMap, fallbackWeight] = await Promise.all([stepsByDate(userId, from, to), profileWeight(userId)]);
  const [foods, activities, water, weights, priorWeight, tasks, habits, marks] = await Promise.all([
    FoodLog.find({ userId, date: range }).select('date mealType nutritionTotal').lean(),
    ActivityLog.find({ userId, date: range }).select({ date: 1, durationMinutes: 1, caloriesBurned: 1, sets: { $slice: 1 } }).lean(),
    WaterLog.find({ userId, date: range }).select('date amountMl').lean(),
    weightPoints(userId, { date: range }),
    weightPoints(userId, { date: { $lt: from } }, { sort: -1, limit: 4 }).then((p) => (p.length ? p[p.length - 1] : null)),
    Task.find({ userId, date: range, ...VISIBLE_TASK }).select('date completed').lean(),
    HabitLog.find({ userId, date: range }).select('date completed').lean(),
    DayMark.find({ userId, date: range }).select('date complete').lean(),
  ]);

  const dayMap = new Map(dates.map((d) => [d, emptyDay(d)]));

  for (const m of marks) if (dayMap.has(m.date)) dayMap.get(m.date).complete = m.complete;
  const meals = new Set();
  for (const log of foods) {
    const day = dayMap.get(log.date);
    if (!day) continue;
    if (!meals.has(`${log.date}|${log.mealType}`)) { meals.add(`${log.date}|${log.mealType}`); day.mealTypes += 1; }
    const n = log.nutritionTotal || {};
    day.calories += Number(n.calories || 0);
    day.protein += Number(n.protein || 0);
    day.carbohydrates += Number(n.carbohydrates || 0);
    day.fat += Number(n.fat || 0);
    day.fiber += Number(n.fiber || 0);
    day.sugar += Number(n.sugar || 0);
    day.sodium += Number(n.sodium || 0);
  }
  for (const log of activities) {
    const day = dayMap.get(log.date);
    if (!day) continue;
    day.exerciseMinutes += Number(log.durationMinutes || 0);
    if (!(Array.isArray(log.sets) && log.sets.length)) day.overlapMinutes += Number(log.durationMinutes || 0);
    day.caloriesBurned += Number(log.caloriesBurned || 0);
  }
  for (const log of water) {
    const day = dayMap.get(log.date);
    if (day) day.waterMl += Number(log.amountMl || 0);
  }
  for (const t of tasks) {
    const day = dayMap.get(t.date);
    if (!day) continue;
    day.tasksTotal += 1;
    if (t.completed) day.tasksCompleted += 1;
  }
  for (const h of habits) {
    const day = dayMap.get(h.date);
    if (day && h.completed) day.habitsCompleted += 1;
  }

  // Weight is carried forward between weigh-ins so charts have a continuous line,
  // while `weighIn` still tells you which days were real measurements.
  const measured = new Map();
  for (const w of weights) measured.set(w.date, Number(w.weightKg)); // last entry of the day wins
  let last = priorWeight ? Number(priorWeight.weightKg) : null;
  for (const d of dates) {
    const day = dayMap.get(d);
    if (measured.has(d)) {
      last = measured.get(d);
      day.weighIn = true;
    }
    day.weightKg = last;
  }
  // Steps are counted automatically: their calories are added to that day's total burned.
  for (const d of dates) {
    const day = dayMap.get(d);
    day.steps = stepMap.get(d) || 0;
    // the weight of THAT day (carried forward from the weight log), never today's weight and never a default: null = unknown, shown as calculating
    day.stepCalories = stepCalories(day.steps, day.weightKg || fallbackWeight);
    day.caloriesBurned += day.stepCalories || 0;
  }

  const days = dates.map((d) => dayMap.get(d));
  const totals = days.reduce(
    (a, d) => {
      a.calories += d.calories;
      a.protein += d.protein;
      a.waterMl += d.waterMl;
      a.exerciseMinutes += d.exerciseMinutes;
      a.caloriesBurned += d.caloriesBurned;
      a.steps += d.steps;
      a.tasksCompleted += d.tasksCompleted;
      a.tasksTotal += d.tasksTotal;
      a.habitsCompleted += d.habitsCompleted;
      return a;
    },
    { calories: 0, protein: 0, waterMl: 0, exerciseMinutes: 0, caloriesBurned: 0, steps: 0, tasksCompleted: 0, tasksTotal: 0, habitsCompleted: 0 }
  );
  return { from, to, days, totals, rangeDays: days.length };
}

/** Everything logged on a single date, plus a summary — the one call the dashboards need. */
/** `profile`: pass the profile the caller already loaded (or null when there is none) and the day does not read it again. */
async function getDayDetails(userId, date, { profile } = {}) {
  const knownKg = profile === undefined ? undefined : (profile ? profile.currentWeightKg : null);
  const [stepMap, fallbackWeight] = await Promise.all([stepsByDate(userId, date, date), weightOnOrBefore(userId, date, knownKg)]);
  const [food, exercise, water, weight, tasks, habits] = await Promise.all([
    FoodLog.find({ userId, date }).sort({ createdAt: -1 }).lean(),
    ActivityLog.find({ userId, date }).sort({ createdAt: -1 }).lean(),
    WaterLog.find({ userId, date }).sort({ createdAt: -1 }).lean(),
    weightEntries(userId, { date }),
    Task.find({ userId, date, ...VISIBLE_TASK }).sort({ completed: 1, time: 1, createdAt: 1 }).lean(),
    HabitLog.find({ userId, date }).sort({ createdAt: -1 }).lean(),
  ]);
  const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const stepWeight = weight.length ? Number(weight[0].weightKg) : fallbackWeight;   // the weight of that day
  const stepKcal = stepCalories(stepMap.get(date) || 0, stepWeight);
  const clockMin = sum(exercise.filter((x) => !(Array.isArray(x.sets) && x.sets.length)), (x) => x.durationMinutes);
  const meals = { breakfast: 0, lunch: 0, dinner: 0, snacks: 0 };
  for (const l of food) if (meals[l.mealType] !== undefined) meals[l.mealType] += Number(l.nutritionTotal?.calories || 0);

  return {
    date,
    food,
    exercise,
    water,
    weight,
    tasks,
    habits,
    summary: {
      // Entries whose calories disagree with their own macros (4/4/9, gap 15 %+): the day's calories and macros then describe different food.
      // Calories are what the day counts; this only points at the entries worth a second look.
      mismatches: food.map((x) => ({ id: String(x._id), name: x.foodName, mealType: x.mealType, ...macroMismatch({ calories: x.nutritionTotal?.calories, protein: x.nutritionTotal?.protein, carbs: x.nutritionTotal?.carbohydrates, fat: x.nutritionTotal?.fat }) })).filter((m) => m.mismatch).map(({ id, name, mealType, kcal, macroKcal, gap, pct }) => ({ id, name, mealType, kcal, macroKcal, gap, pct })),
      calories: sum(food, (x) => x.nutritionTotal?.calories),
      protein: sum(food, (x) => x.nutritionTotal?.protein),
      carbohydrates: sum(food, (x) => x.nutritionTotal?.carbohydrates),
      fat: sum(food, (x) => x.nutritionTotal?.fat),
      fiber: sum(food, (x) => x.nutritionTotal?.fiber),
      sugar: sum(food, (x) => x.nutritionTotal?.sugar),
      sodium: sum(food, (x) => x.nutritionTotal?.sodium),   // same key GET /api/food-logs/summary has, so one /day call can fill the dashboard
      meals,
      waterMl: sum(water, (x) => x.amountMl),
      exerciseMinutes: sum(exercise, (x) => x.durationMinutes),
      workoutCalories: sum(exercise, (x) => x.caloriesBurned),
      steps: stepMap.get(date) || 0,
      stepDistanceKm: stepDistanceKm(stepMap.get(date) || 0),   // same value GET /api/activities/summary gives
      stepCalories: stepKcal,
      caloriesBurned: sum(exercise, (x) => x.caloriesBurned) + (stepKcal || 0),
      // minutes of workouts whose calories come from the clock (no logged sets); only these can hold the same walking as the steps (energy.stepOverlapKcal)
      overlapMinutes: clockMin,
      // steps counted during such a workout are already in its calories: this much of stepCalories is not extra
      stepOverlap: stepOverlapKcal(stepKcal || 0, clockMin, stepWeight),
      weightKg: weight.length ? Number(weight[0].weightKg) : null,
    },
  };
}

/** Counters that feed the "total" badges (10 tasks done, 50 workouts, 100 L of water…).
 *  `profile` (or { analysisFrom }): after a Fresh start only rows on or after the reset day count. Omit it for true lifetime totals. */
async function lifetimeTotals(userId, profile = null) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const af = analysisFromOf(profile);
  const since = af ? { date: { $gte: af } } : {};
  const [tasksCompleted, workouts, foodEntries, weighIns, habitCompletions, water] = await Promise.all([
    Task.countDocuments({ userId, completed: true, ...VISIBLE_TASK, ...since }),
    ActivityLog.countDocuments({ userId, ...since }),
    FoodLog.countDocuments({ userId, ...since }),
    WeightLog.countDocuments({ userId, ...since }),
    HabitLog.countDocuments({ userId, completed: true, ...since }),
    WaterLog.aggregate([{ $match: { userId: uid, ...since } }, { $group: { _id: null, ml: { $sum: '$amountMl' } } }]),
  ]);
  return {
    tasksCompleted,
    workouts,
    foodEntries,
    weighIns,
    habitCompletions,
    waterLiters: Math.floor(((water[0] && water[0].ml) || 0) / 1000),
  };
}

module.exports = { buildHistory, getDayDetails, lifetimeTotals, VISIBLE_TASK, emptyDay };
