// When the current fat-loss plan started (Profile.dietStartedOn), so maintenance can leave out its first 14 days.
//   'YYYY-MM-DD' = started that day   '' = not on a new plan   null / missing = saved before this field: the North Star plan's start is used.
const { goalDirection, expectedEnergy } = require('./energy');

function dietStartOf(profile) {
  const d = profile?.dietStartedOn;
  if (typeof d === 'string') return d;
  return profile?.plan?.active ? profile.plan.startDate || '' : '';
}

/** What the maintenance estimator needs to know about this person (adaptiveTdee options). */
function tdeeOptions(profile, e, today) {
  return { target: e?.calorieTarget, today, tickSince: profile?.dayTickSince || '', dietStart: e?.direction === 'lose' ? dietStartOf(profile) : '' };
}

/** Call after any save that may change the goal weight, with the profile as it was BEFORE the save. */
async function trackDietStart(uid, before, today) {
  const Profile = require('../models/Profile');
  const after = await Profile.findOne({ userId: uid }).lean();
  if (!after) return;
  const oldKg = Number(before?.goals?.targetWeightKg) || 0, newKg = Number(after.goals?.targetWeightKg) || 0;
  if (oldKg === newKg) return;
  const was = goalDirection(after.currentWeightKg, oldKg), is = goalDirection(after.currentWeightKg, newKg);
  let next;
  if (is !== 'lose') next = '';
  else if (was !== 'lose') next = today;
  else if (typeof after.dietStartedOn !== 'string') next = dietStartOf(before);   // already dieting: a new goal number is not a new diet
  if (next !== undefined) await Profile.updateOne({ userId: uid }, { $set: { dietStartedOn: next } });
}

module.exports = { dietStartOf, tdeeOptions, trackDietStart };
