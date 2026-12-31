// The in-app assistant. It reads the person's own data and answers in plain language (see lib/assistant.js).
// Nothing leaves the server: no outside AI service, nothing paid.
const express = require('express');
const FoodLog = require('../models/FoodLog');
const Food = require('../models/Food');
const Habit = require('../models/Habit');
const Profile = require('../models/Profile');
const { requireAuth } = require('../middleware/auth');
const { wrap } = require('../lib/http');
const { rateLimit } = require('../middleware/rateLimit');
const v = require('../lib/validate');
const { addDays, todayUtc } = require('../lib/dates');
const { loadCore } = require('../lib/planData');
const { loadJourney } = require('../lib/journeyData');
const { smoothTrend, trendRate } = require('../lib/trendWeight');
const { estimateWeight, analysisRate } = require('../lib/weightEstimate');
const { detectPlateau } = require('../lib/plateau');
const { weeksToGoal, limitTargets, effectiveGoalKg } = require('../lib/energy');
const { budgetForDay } = require('../lib/dayBudget');
const { suggestFoods } = require('../lib/suggest');
const { loadPlanContext } = require('../lib/planContext');
const { answer, suggestionsFor } = require('../lib/assistant');

const router = express.Router();
router.use(requireAuth);
router.use(rateLimit({ windowMs: 60_000, max: 40, keyFn: (req) => req.user?.id || req.ip, message: 'One question at a time, please. Try again in a moment.' }));

const visible = (uid) => ({ $or: [{ userId: null }, { userId: { $exists: false } }, { userId: uid }] });
const SHARE = { breakfast: 0.25, lunch: 0.34, dinner: 0.31, snacks: 0.10 };
// Eating-out quick adds and dated placeholders ("10th oct lunch") are not real foods: never suggest them.
const PLACEHOLDER = /(quick add|eating out|restaurant|^\s*\d{1,2}(st|nd|rd|th)?\s+[a-z]+\s+(breakfast|lunch|dinner|snacks?)|^(breakfast|lunch|dinner|snacks?)\s*$)/i;
const nextMeal = (h) => (h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snacks' : 'dinner');
const sum = (a) => a.reduce((x, y) => x + y, 0);

const { clampFilter } = require('../lib/analysisWindow');
async function buildSnapshot(uid, today, hour) {
  const core = await loadCore(uid, today, { historyDays: 14 });
  const pcA = await loadPlanContext(uid, { today, profile: core.profile });
  const day = core.days.find((d) => d.date === today) || {};
  const week = core.days.filter((d) => d.date > addDays(today, -7));
  const [journey, logs, habitCount, recentLogs] = await Promise.all([
    loadJourney(uid, today).catch(() => null),
    FoodLog.find(clampFilter(core.profile, { userId: uid, date: { $gt: addDays(today, -7), $lte: today } })).select('foodName nutritionTotal date').lean(),
    Habit.countDocuments({ userId: uid, isActive: true }),
    FoodLog.find({ userId: uid, date: { $gt: addDays(today, -30), $lte: today } }).select('foodId date').lean(),
  ]);
  const todayLogs = await FoodLog.find({ userId: uid, date: today }).select('mealType').lean();
  const mealsToday = {}; for (const l of todayLogs) mealsToday[l.mealType] = true;
  const p = core.profile || {};
  const target = core.target || 0;

  // biggest calorie sources this week
  const byName = new Map();
  for (const l of logs) byName.set(l.foodName, (byName.get(l.foodName) || 0) + Number(l.nutritionTotal?.calories || 0));
  const topFoods = [...byName.entries()].map(([name, kcal]) => ({ name, kcal: Math.round(kcal) })).sort((a, b) => b.kcal - a.kcal).slice(0, 4);

  // weekends vs weekdays
  const eatenDays = core.days.filter((d) => d.calories > 0);
  const we = eatenDays.filter((d) => [0, 6].includes(new Date(`${d.date}T00:00:00Z`).getUTCDay()));
  const wd = eatenDays.filter((d) => ![0, 6].includes(new Date(`${d.date}T00:00:00Z`).getUTCDay()));
  let weekendSkew = '';
  if (we.length >= 2 && wd.length >= 4) {
    const a = sum(we.map((d) => d.calories)) / we.length, b = sum(wd.map((d) => d.calories)) / wd.length;
    if (a > b * 1.15) weekendSkew = `Weekends average ${Math.round(a)} kcal against ${Math.round(b)} on weekdays. That gap can erase a whole week's deficit.`;
  }

  // weight
  const series = core.weights.length ? smoothTrend(core.weights) : [];
  const latest = core.weights.length ? core.weights[core.weights.length - 1].weightKg : p.currentWeightKg || null;
  const g = p.goals || {};
  const estimate = estimateWeight({ days: core.days, weights: core.weights, profile: p, today });
  const measuredRate = series.length >= 3 ? trendRate(series, today) : null;
  const { ratePerWeek: rate, source: rateSource } = analysisRate({ measuredRate, lastWeighIn: core.weights.length ? core.weights[core.weights.length - 1].date : null, today, estimate });
  let pl = (core.weights.length >= 3 || (estimate && estimate.meaningful)) ? detectPlateau({ weights: core.weights, profile: p, today, target, estimate }) : null;
  if (pl && (pl.status === 'plateau' || pl.status === 'wrong_direction')) {
    const hint = await require('./coachRoutes').cycleHintFor(uid, today).catch(() => null);          // one small read, only when the scale looks flat
    if (hint) pl = detectPlateau({ weights: core.weights, profile: p, today, target, estimate, cycle: hint });
  }
  const weight = {
    latestKg: latest, trendKg: series.length ? series[series.length - 1].trendKg : null, targetKg: g.targetWeightKg || null, paceKg: g.weeklyPaceKg || null,
    ratePerWeek: rateSource === 'scale' && Number.isFinite(rate) ? Math.round(rate * 100) / 100 : null,
    etaWeeks: latest && g.targetWeightKg ? weeksToGoal(latest, effectiveGoalKg({ ...p, goals: g }), rateSource === 'scale' && Math.abs(rate) > 0.1 ? Math.abs(rate) : g.weeklyPaceKg || 0.5) : null,
    plateau: pl && ['plateau', 'wrong_direction', 'drifting', 'estimated_up', 'estimated'].includes(pl.status) ? pl.message : '',
    rateSource, estimatedChangeKg: estimate && estimate.meaningful ? estimate.deltaKg : null,
  };

  // "what should I eat next": foods from the person's own history that fit what is left
  const balance = budgetForDay(p, day);   // core.days rows carry eventExtra (planData.loadCore)
  const remaining = { calories: balance.remaining, protein: (core.ranges?.protein?.goal || 0) - (day.protein || 0), fiber: (core.ranges?.fiber?.goal || 0) - (day.fiber || 0) };
  const mealKey = nextMeal(hour);
  const mealBudget = Math.max(0, Math.min(Math.round(balance.remaining), Math.round((balance.budget || target) * SHARE[mealKey])));
  const mealProtein = core.ranges ? Math.max(0, Math.round(Math.min(Math.max(0, core.ranges.protein.goal - (day.protein || 0)), core.ranges.protein.goal * SHARE[mealKey] * 1.2))) : 0;
  const ids = [...new Set(recentLogs.map((l) => String(l.foodId)))].slice(0, 300);
  const recentIds = new Set(ids);
  let ideas = [];
  if (ids.length && mealBudget > 60) {
    const foods = pcA.excluder.keep(pcA.decorate((await Food.find({ _id: { $in: ids }, hidden: { $ne: true }, ...visible(uid) }).lean()).filter((f) => !PLACEHOLDER.test(f.name) && Number(f.calories) <= mealBudget * 1.05)), (f) => f.name, (f) => ({ ingredients: f.ingredients }));
    ideas = suggestFoods(foods, { calories: mealBudget, protein: mealProtein, fiber: 0 }, { mealType: mealKey, recentIds, limit: 8 })
      .map((x) => ({ name: x.food.name, qty: `${x.food.servingSize} ${x.food.servingUnit}`, kcal: Math.round(x.food.calories), protein: Math.round(x.food.protein) }));
  }
  const sleepH = core.sleep[today] ?? core.sleep[addDays(today, -1)] ?? null;

  return {
    name: (p.name || '').split(' ')[0] || '', hour, balance: { target: balance.target, budget: balance.budget, bonus: balance.bonus, remaining: balance.remaining }, today: day, week, targets: { ...(journey?.targets || {}), calories: target }, ranges: core.ranges,
    limits: target ? limitTargets(balance.budget || target) : null, journey, streak: journey?.streak || null, weight, topFoods, weekendSkew, ideas, habitCount, mealsToday, sleepH, meal: { key: mealKey, budget: mealBudget, protein: mealProtein },
    steps7: week.length ? sum(week.map((d) => d.steps || 0)) / week.length : 0,
    excluder: pcA.excluder, prefDiet: pcA.settings.diet,
  };
}

// POST /api/assistant/ask { question, today?, hour? } -> { text, mood, actions, chips, topic }
router.post('/ask', wrap(async (req, res) => {
  const question = String(req.body?.question ?? '').slice(0, 300);
  const today = req.body?.today ? v.date(req.body.today, 'today') : todayUtc();
  const hour = Number.isFinite(Number(req.body?.hour)) ? Math.min(23, Math.max(0, Number(req.body.hour))) : new Date().getUTCHours();
  const snap = await buildSnapshot(req.user.id, today, hour);
  res.json({ success: true, ...answer(question, snap) });
}));

// GET /api/assistant/chips?today=&hour= — starter questions that fit the moment.
router.get('/chips', wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  const hour = Number.isFinite(Number(req.query.hour)) ? Number(req.query.hour) : 12;
  const snap = await buildSnapshot(req.user.id, today, hour);
  res.json({ success: true, chips: suggestionsFor(snap), greeting: answer('hello', snap).text });
}));

module.exports = router;
module.exports.buildSnapshot = buildSnapshot;
