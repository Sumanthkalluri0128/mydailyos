// Writing a weigh-in, and keeping the profile's current weight in step with the WeightLog (the one source of truth for weight).
// Used by /api/weight and by PATCH /api/profile when it is given a person's very first weight.
const WeightLog = require('../models/WeightLog');
const Profile = require('../models/Profile');
const CoachState = require('../models/CoachState');
const { refreshStoredTarget } = require('./profileEnergy');
const { markCoachDirty, markDailyDirty } = require('./coachDirty');
const { createOnce } = require('./idempotent');
const { scalesOf, latestWeightKg, relearn } = require('./weightData');
const W = require('./weightScales');

const mainFilter = (id) => (id === W.MAIN_ID ? { $in: ['', W.MAIN_ID, null] } : id);
const sidFilter = (id) => ({ scaleId: mainFilter(id) });

/** The scale a request means. Missing or unknown (deleted on another device while this write waited offline) = the reference scale. */
function pickScale(raw, cur) {
  const id = raw === undefined || raw === null ? '' : String(raw);
  return cur.scales.some((s) => s.id === id) ? id : cur.referenceId;
}

// Analysis always reads calibrated weights (lib/weightData.js). Anything that changes a reading, a scale or an offset ends here:
// the profile's current weight follows the newest calibrated weigh-in, the calorie plan and both coaches re-read.
// With no weigh-in left the profile KEEPS its last weight: it is never emptied.
async function syncProfileWeight(userId) {
  const latest = await latestWeightKg(userId);
  const profile = latest > 0
    ? await Profile.findOneAndUpdate({ userId }, { $set: { currentWeightKg: latest } }, { upsert: true, new: true })
    : await Profile.findOne({ userId });
  if (profile) await refreshStoredTarget(Profile, profile); // a new weight moves the calorie plan
  await markCoachDirty(CoachState, userId);    // the weekly coach re-reads its signals (a fast trend is re-checked today, not next week)
  await markDailyDirty(CoachState, userId);    // ... and today's daily decision is re-worked from the new trend
}

/** One weigh-in per day PER SCALE. `notes` undefined = leave the note as it is. `cur` = scalesOf(uid), already read by the caller. */
async function saveWeighIn(uid, { date, weightKg, notes, scaleId, clientId }, cur) {
  const existing = await WeightLog.find({ userId: uid, date, ...sidFilter(scaleId) }).sort({ createdAt: -1 });
  let log;
  let updated = false;
  if (existing.length) {
    log = existing[0];
    log.weightKg = weightKg;
    log.scaleId = scaleId;
    if (notes !== undefined) log.notes = notes;
    if (clientId) log.clientId = clientId;
    await log.save();
    if (existing.length > 1) await WeightLog.deleteMany({ _id: { $in: existing.slice(1).map((x) => x._id) } });
    updated = true;
  } else {
    ({ doc: log } = await createOnce(WeightLog, uid, clientId, { date, weightKg, notes: notes || '', scaleId }));
  }
  const learned = await relearn(uid);
  await syncProfileWeight(uid);
  return { log, updated, learned };
}

/** Has this person ever weighed in (and kept it)? */
const hasWeighIn = async (uid) => !!(await WeightLog.exists({ userId: uid }));

module.exports = { pickScale, sidFilter, syncProfileWeight, saveWeighIn, hasWeighIn };
