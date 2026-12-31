const CoachState = require('../models/CoachState');

/** The person's coach record, created if missing. The create is one atomic upsert, so two first requests arriving
 *  together cannot both insert (that failed one of them with 409 "Duplicate entry"). */
async function getState(uid) {
  const found = await CoachState.findOne({ userId: uid });
  if (found) return found;
  try { await CoachState.updateOne({ userId: uid }, { $setOnInsert: { userId: uid } }, { upsert: true }); }
  catch (e) { if (!e || e.code !== 11000) throw e; } // another request created it first: read theirs
  return (await CoachState.findOne({ userId: uid })) || new CoachState({ userId: uid });
}

module.exports = { getState };
