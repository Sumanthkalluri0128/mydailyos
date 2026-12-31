// Measured maintenance: what your food log and your weight trend say you really burn. It steers the calorie target (energy.blendTdee),
// so the plan follows your real progress instead of only the formula. The maths is pure (measuredFrom); refreshMeasuredTdee is the database side.
const { adaptiveMaintenance, MIN } = require('./adaptiveTdee');
const { expectedEnergy } = require('./energy');
const { addDays } = require('./dates');
const { clampFrom, isBefore } = require('./analysisWindow');
const { tdeeOptions, dietStartOf } = require('./dietStart');
const { countedFrom } = require('./completeDay');

/** @param days ascending history rows [{date, calories, weightKg, weighIn}]  @returns {ratio, kcal, confidence, asOf, loggedDays, weighIns} | null */
function measuredFrom(profile, days, today) {
  const e = expectedEnergy({ ...(profile || {}), measuredTdee: null }); // the pure formula: the reading must never feed on itself
  if (!e) return null;
  // 35 finished days: the estimator leaves today out (still being logged), so one more row is read.
  const hist = days.filter((d) => d.date <= today && !isBefore(profile, d.date)).slice(-36);   // fresh start: nothing before the reset day
  const ad = adaptiveMaintenance(hist.map((d) => ({ ...d, weightKg: d.weighIn ? d.weightKg : null, weighIn: !!d.weighIn })), e.tdee, tdeeOptions(profile, e, today));
  if (!ad || !(ad.estimate > 0)) return null;
  return { ratio: Math.round((ad.estimate / e.tdee) * 1000) / 1000, kcal: ad.estimate, confidence: ad.confidence, asOf: today, loggedDays: ad.loggedDays, weighIns: ad.weighIns };
}

/** Once a day (or when forced): recompute and store profile.measuredTdee. Returns the (possibly updated) profile. */
async function refreshMeasuredTdee(uid, today, { force = false } = {}) {
  const Profile = require('../models/Profile');
  const { buildHistory } = require('./progress');
  let profile = await Profile.findOne({ userId: uid });
  if (!profile) return profile;
  if (!force && profile.measuredTdee && profile.measuredTdee.asOf === today) return profile;
  const hist = await buildHistory(uid, clampFrom(profile, addDays(today, -35)), today);
  // No usable reading is stored too ({asOf, ratio: null}), so the history is read once a day, not on every call; blendTdee ignores it.
  const plain = profile.toObject();
  let next = measuredFrom(plain, hist.days, today);
  // While a new diet is still settling there can be no reading: keep the one from before it instead of dropping back to the formula.
  const from = countedFrom(dietStartOf(plain));
  if (!next && from && today <= addDays(from, MIN.spanDays + 1) && plain.measuredTdee?.ratio) next = { ...plain.measuredTdee, asOf: today };
  if (!next) next = { asOf: today, ratio: null, confidence: 'none', loggedDays: 0, weighIns: 0 };
  return (await Profile.findOneAndUpdate({ userId: uid }, { $set: { measuredTdee: next } }, { new: true })) || profile;
}

module.exports = { measuredFrom, refreshMeasuredTdee };
