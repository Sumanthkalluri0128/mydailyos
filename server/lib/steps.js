// Steps -> calories. The conversion is the SHARED one (energy.stepCalories: about 0.0005 kcal per step per kg of body weight, 10,000 steps at 70 kg = 350 kcal)
// and there is NO default weight: with no real body weight the answer is null and the screens show a calculating state.
// The server owns the number: the website reads it from /api/activities/summary and /api/health-logs/steps/day, the phone uses the same shared formula.
const { stepCalories, stepDistanceKm, KCAL_PER_STEP_PER_KG } = require('./energy');
const HealthLog = require('../models/HealthLog');
const Profile = require('../models/Profile');

async function stepsByDate(userId, from, to) {
  const rows = await HealthLog.find({ userId, type: 'steps', date: { $gte: from, $lte: to } }).select('date value').lean();
  return new Map(rows.map((r) => [r.date, Number(r.value) || 0]));
}
/** When the saved step count of a day was last written (a phone sync or a manual entry), as an ISO string, or null. */
async function stepsUpdatedAt(userId, date) {
  const r = await HealthLog.findOne({ userId, type: 'steps', date }).select('updatedAt createdAt measuredAt').lean();
  const t = r && (r.measuredAt || r.updatedAt || r.createdAt);
  return t ? new Date(t).toISOString() : null;
}
/** The profile's current weight, or null when there is none. (Never a default.) */
async function profileWeight(userId) {
  const w = Number((await Profile.findOne({ userId }).select('currentWeightKg').lean())?.currentWeightKg);
  return w > 0 ? w : null;
}
/** The weight that applied on `date`: the newest weigh-in on or before it, else the profile weight, else null. Past days keep their own calories when the weight changes later. */
async function weightOnOrBefore(userId, date, knownProfileKg) {
  try {
    const { weightPoints } = require('./weightData');
    const pts = await weightPoints(userId, { date: { $lte: date } }, { sort: -1, limit: 4 });
    const last = pts.length ? Number(pts[pts.length - 1].weightKg) : 0;
    if (last > 0) return last;
  } catch { /* fall through to the profile */ }
  // A caller that already loaded the profile passes its weight (a number, or null for none), so the profile is not read a second time.
  if (knownProfileKg !== undefined) { const w = Number(knownProfileKg); return w > 0 ? w : null; }
  return profileWeight(userId);
}

module.exports = { stepCalories, stepDistanceKm, stepsByDate, stepsUpdatedAt, profileWeight, weightOnOrBefore, KCAL_PER_STEP_PER_KG };
