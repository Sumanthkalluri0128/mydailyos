// Loads what the plan / fat-loss endpoints share: profile, daily history, weigh-ins, sleep, strength days and targets.
const { planOf } = require('./weightGoal');
const Profile = require('../models/Profile');
const { weightPoints } = require('./weightData');
const HealthLog = require('../models/HealthLog');
const ActivityLog = require('../models/ActivityLog');
const { buildHistory } = require('./progress');
const { targetsFor } = require('./journeyData');
const { eventExtraMap } = require('./eventExtra');
const { dailyTarget, expectedEnergy, calorieFloorOf, resolveTargets } = require('./energy');
const { addDays } = require('./dates');
const { clampFrom, clampFilter } = require('./analysisWindow');

async function loadCore(uid, today, { historyDays = 60 } = {}) {
  const profile = await Profile.findOne({ userId: uid }).lean();
  // Fresh start: nothing before the reset day is analysed (history rows, weigh-ins, sleep, strength days).
  const from = clampFrom(profile, addDays(today, -(historyDays - 1)));
  const [history, weightRows, sleepRows, strengthRows] = await Promise.all([
    buildHistory(uid, from, today),
    weightPoints(uid, clampFilter(profile)),
    HealthLog.find({ userId: uid, type: 'sleep', date: { $gte: from, $lte: today } }).select('date value').lean(),
    ActivityLog.find({ userId: uid, date: { $gte: from, $lte: today }, 'sets.0': { $exists: true } }).select('date').lean(),
  ]);
  const p = profile || {};
  const targets = targetsFor(p);
  targets.extraByDate = await eventExtraMap(uid, history.days.map((d) => d.date), p);
  for (const d of history.days) d.eventExtra = targets.extraByDate[d.date] || 0;   // every consumer of these rows (coach, assistant, estimate) judges a day by Home's budget
  const e = expectedEnergy(p);
  return {
    profile: p, days: history.days, weights: weightRows.map((w) => ({ date: w.date, weightKg: Number(w.weightKg) })),
    sleep: Object.fromEntries(sleepRows.map((r) => [r.date, Number(r.value)])),
    strengthDates: new Set(strengthRows.map((r) => r.date)),
    targets, energy: e, target: dailyTarget(p), direction: e?.direction || 'maintain',
    ranges: e ? resolveTargets(p).ranges : null,
    floor: calorieFloorOf(p),
  };
}

/** The corridor plan object trendWeight expects, from the stored plan (or null when there is none). */
function corridorPlan(profile) {
  const pl = planOf(profile);
  if (!pl.active || !(pl.startKg > 0) || !(pl.targetKg > 0)) return null;
  return { startKg: pl.startKg, targetKg: pl.targetKg, startDate: pl.startDate, paceKgPerWeek: pl.paceKg };
}

module.exports = { loadCore, corridorPlan };
