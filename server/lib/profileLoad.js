// The profile exactly as GET /api/profile returns it. ONE function, used by that route and by GET /api/progress/day?include=profile,
// so the one-call Home / dashboard load gets the very same object (auto activity, measured maintenance, stored target, `targets` / `progress` views)
// and never a raw document that would make the calorie target differ from what the profile screen shows.
const { ageFromDob } = require('./energy');
const Profile = require('../models/Profile');
const { refreshStoredTarget } = require('./profileEnergy');
const { refreshMeasuredTdee } = require('./measuredMaintenance');
const { refreshAutoActivity } = require('./dailyCoachData');
const { endBreak, breakExpired } = require('./planState');
const { todayUtc, addDays } = require('./dates');
const { profileWithViews } = require('./progressView');
const { ensureHealthFlags } = require('./healthFlags');
const { ensureDietPref } = require('./dietPref');
const { weightPoints } = require('./weightData');

const { clampFilter } = require('./analysisWindow');
// Fresh start: the weights behind the profile's progress views never include a weigh-in before the reset day.
const recentWeights = (uid, profile) => weightPoints(uid, clampFilter(profile, { date: { $gte: addDays(todayUtc(), -400) } }));
const validDay = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? String(s) : null);

/** `today` is the optional ?today=YYYY-MM-DD the caller sent; anything else falls back to the server's UTC day. */
async function loadProfileView(uid, today) {
  const day = validDay(today) || todayUtc();
  let profile = (await Profile.findOne({ userId: uid })) || (await Profile.create({ userId: uid }));
  if (profile.healthFlags === undefined) { await ensureHealthFlags(uid); profile = (await Profile.findOne({ userId: uid })) || profile; }
  if (profile.dietPref === undefined) { await ensureDietPref(uid); profile = (await Profile.findOne({ userId: uid })) || profile; }
  // A finished maintenance break hands the calorie target back to the plan the next time the profile is read.
  if (breakExpired(profile, todayUtc())) profile = (await Profile.findOneAndUpdate({ userId: uid }, { $set: endBreak(profile, todayUtc()) }, { new: true })) || profile;
  // Automatic activity: yesterday's steps and training keep the calorie target's level current (once a day, never on one lazy day).
  try { profile = (await refreshAutoActivity(uid, day)) || profile; } catch (_) { /* the profile still loads */ }
  // Measured maintenance (food log + weight trend) steers the target; refreshed once a day. Never blocks the profile.
  try { profile = (await refreshMeasuredTdee(uid, day)) || profile; profile = (await refreshStoredTarget(Profile, profile)) || profile; } catch (_) { /* the profile still loads */ }
  // Older profiles: start counting the age from today so it advances every year from now on (never guesses a past date).
  // With a date of birth the stored age follows the birthday, for readers that use `age` directly.
  const dobAge = ageFromDob(profile.dateOfBirth);
  if (dobAge !== null && dobAge > 0 && dobAge !== profile.age) profile = (await Profile.findOneAndUpdate({ userId: uid }, { $set: { age: dobAge, ageSetAt: todayUtc() } }, { new: true })) || profile;
  if (profile.age > 0 && !profile.ageSetAt) profile = (await Profile.findOneAndUpdate({ userId: uid }, { $set: { ageSetAt: todayUtc() } }, { new: true })) || profile;
  return profileWithViews(profile, await recentWeights(uid, profile));
}

module.exports = { loadProfileView };
