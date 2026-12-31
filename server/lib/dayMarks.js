// The database side of the "Day complete" tick (the rule itself is lib/completeDay.js).
const Profile = require('../models/Profile');
const DayMark = require('../models/DayMark');
const { buildHistory } = require('./progress');
const { maintenanceNeed } = require('./adaptiveTdee');
const { expectedEnergy } = require('./energy');
const { countedFrom, isCompleteDay } = require('./completeDay');
const { tdeeOptions } = require('./dietStart');
const { addDays, todayUtc } = require('./dates');
const { clampFrom } = require('./analysisWindow');

/** The tick for `date`, and how many more complete days maintenance needs as of `today`. */
async function dayStatus(uid, date, today) {
  const [mark, profile] = await Promise.all([DayMark.findOne({ userId: uid, date }).lean(), Profile.findOne({ userId: uid }).lean()]);
  const e = expectedEnergy({ ...(profile || {}), measuredTdee: null });
  let needed = null, countsFrom = '';
  if (e) {
    const o = tdeeOptions(profile, e, today);
    const { days } = await buildHistory(uid, clampFrom(profile, addDays(today, -35)), today);
    needed = maintenanceNeed(days.map((d) => ({ ...d, weightKg: d.weighIn ? d.weightKg : null })), e.tdee, o).loggedDays;
    countsFrom = countedFrom(o.dietStart);
  }
  return { date, complete: mark ? mark.complete : null, needed, countsFrom: countsFrom > today ? countsFrom : '' };
}

/** How many of the days in these food-log rows are complete. Ticks are only read for someone who has used the tick. */
async function countCompleteDays(uid, profile, foodRows, target) {
  const tickSince = profile?.dayTickSince || '';
  const byDate = new Map();
  for (const l of foodRows || []) {
    const d = byDate.get(l.date) || { date: l.date, calories: 0, meals: new Set(), complete: null };
    d.calories += Number(l.nutritionTotal?.calories) || 0; d.meals.add(l.mealType); byDate.set(l.date, d);
  }
  if (tickSince && byDate.size) {
    for (const m of await DayMark.find({ userId: uid, date: { $in: [...byDate.keys()] } }).select('date complete').lean()) byDate.get(m.date).complete = m.complete;
  }
  return [...byDate.values()].filter((d) => isCompleteDay({ ...d, mealTypes: d.meals.size }, { target, tickSince })).length;
}

async function saveDayMark(Model, uid, date, complete) {
  const save = () => Model.updateOne({ userId: uid, date }, { $set: { complete } }, { upsert: true });
  try { await save(); } catch (e) { if (e?.code !== 11000) throw e; await save(); }   // two devices ticking the same new day at once
  if (!complete) return;
  // Set once. A first tick on an old day (back-filling) must not make every day since then "not complete".
  const floor = addDays(todayUtc(), -1);
  await Profile.updateOne({ userId: uid, dayTickSince: { $in: ['', null] } }, { $set: { dayTickSince: date > floor ? date : floor } });
}

module.exports = { dayStatus, saveDayMark, countCompleteDays };
