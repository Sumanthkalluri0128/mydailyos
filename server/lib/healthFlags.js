// Copies the Food Preferences health answers onto the profile, where the calorie engine reads them.
const Profile = require('../models/Profile');
const FoodPreference = require('../models/FoodPreference');

const setHealthFlags = (userId, flags) => Profile.updateOne({ userId }, { $set: { healthFlags: flags || [] } }, { upsert: true });

/** For a profile saved before the flags lived on it: returns them (read once from Food Preferences, then stored). */
async function ensureHealthFlags(userId) {
  const prefs = await FoodPreference.findOne({ userId }).select('health').lean();
  const flags = prefs?.health?.flags || [];
  await Profile.updateOne({ userId, healthFlags: { $exists: false } }, { $set: { healthFlags: flags } });
  return flags;
}

/** One-time copy at server start, so weekly emails and the coach are right before anyone opens the app. */
async function backfillHealthFlags() {
  let done = 0;
  for await (const p of FoodPreference.find({ 'health.flags.0': { $exists: true } }).select('userId health').lean().cursor()) {
    const r = await Profile.updateOne({ userId: p.userId, healthFlags: { $exists: false } }, { $set: { healthFlags: p.health.flags } });
    done += r.modifiedCount;
  }
  return done;
}

module.exports = { setHealthFlags, ensureHealthFlags, backfillHealthFlags };
