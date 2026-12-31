// Is one feature flag on for this person? A flag that does not exist is off.
const FeatureFlag = require('../models/FeatureFlag');
const { evaluate } = require('./flags');

async function flagFor(key, user) {
  const flag = await FeatureFlag.findOne({ key }).lean();
  return !!flag && evaluate(flag, { id: String(user.id), email: user.email });
}

module.exports = { flagFor };

/** For sign-up: a flag that cannot be read right now counts as off, and never delays or fails the new account. */
async function flagForNewUser(key, user) {
  if (FeatureFlag.db.readyState !== 1) return false;
  try { return await flagFor(key, user); } catch (_) { return false; }
}
module.exports.flagForNewUser = flagForNewUser;
