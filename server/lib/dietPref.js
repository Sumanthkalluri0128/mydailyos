// Copies the Food Preferences diet answer onto the profile, where the calorie engine reads it (vegetarian protein cap). Same idea as healthFlags.js.
const Profile = require('../models/Profile');
const FoodPreference = require('../models/FoodPreference');

const setDietPref = (userId, diet) => Profile.updateOne({ userId }, { $set: { dietPref: diet || '' } }, { upsert: true });

/** For a profile saved before the diet lived on it: returns it (read once from Food Preferences, then stored). */
async function ensureDietPref(userId) {
  const prefs = await FoodPreference.findOne({ userId }).select('diet').lean();
  const diet = prefs?.diet || '';
  await Profile.updateOne({ userId, dietPref: { $exists: false } }, { $set: { dietPref: diet } });
  return diet;
}

/** One-time copy at server start, so weekly emails and the coach are right before anyone opens the app. */
async function backfillDietPref() {
  let done = 0;
  for await (const p of FoodPreference.find({ diet: { $nin: ['', null] } }).select('userId diet').lean().cursor()) {
    const r = await Profile.updateOne({ userId: p.userId, dietPref: { $exists: false } }, { $set: { dietPref: p.diet } });
    done += r.modifiedCount;
  }
  return done;
}

module.exports = { setDietPref, ensureDietPref, backfillDietPref };
