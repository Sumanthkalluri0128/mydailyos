// "Is this token older than the last password change?" A token signed before the password was changed or reset is dead.
// The check is cheap: one lean, single-field read per person, remembered for a short time (TTL_MS). The routes that change a
// password call forget(userId) so the change takes effect on this server at once; other servers catch up within the TTL.
const TTL_MS = 30_000;
const MAX = 5000;
const cache = new Map();   // userId -> { at: ms | null | GONE, until: ms }
const GONE = 'gone';       // the account no longer exists: every token for it is dead

/** Pure rule. iat is whole seconds, changedAt is a Date / ms. A token issued in the same second as the change is allowed
 *  (the fresh token that change-password / sign-in hands back), anything earlier is not. */
function staleToken(iat, changedAt) {
  if (changedAt === GONE) return true;
  if (!changedAt) return false;
  const changed = Math.floor(new Date(changedAt).getTime() / 1000);
  if (!Number.isFinite(changed)) return false;
  if (!Number.isFinite(iat)) return true;     // an old token with no issue time cannot be shown to be newer than the change
  return iat < changed;
}

function remember(userId, at, now) {
  if (cache.size >= MAX) cache.delete(cache.keys().next().value);
  cache.set(userId, { at, until: now + TTL_MS });
}
/** Cached value, or undefined when unknown / expired. */
function peek(userId, now = Date.now()) {
  const c = cache.get(userId);
  return c && c.until > now ? c.at : undefined;
}
function forget(userId) { if (userId === undefined) cache.clear(); else cache.delete(String(userId)); }

/** Look the date up (cache first). `load` returns the passwordChangedAt or null; it may throw. Returns null when it cannot tell. */
async function changedAtOf(userId, load, now = Date.now()) {
  const hit = peek(userId, now);
  if (hit !== undefined) return hit;
  const at = await load(userId);
  if (at === undefined) return undefined;   // unknown (database not readable): say so, remember nothing
  if (at === GONE) { remember(userId, GONE, now); return GONE; }
  const ms = at ? new Date(at).getTime() : null;
  remember(userId, ms, now);
  return ms;
}

/** True when the database can answer right now. Not connected -> the guard steps aside (and the request stays synchronous). */
function dbReady() {
  try { return require('mongoose').connection.readyState === 1; } catch { return false; }
}

/** Default loader: lean + one field. Not connected -> undefined (the request itself will fail on its own; do not stall it for 10 s). */
async function loadFromDb(userId) {
  if (!dbReady()) return undefined;
  const User = require('../models/User');
  const u = await User.findById(userId).select('passwordChangedAt').lean();
  return u ? (u.passwordChangedAt || null) : GONE;
}

module.exports = { GONE, staleToken, changedAtOf, peek, forget, dbReady, loadFromDb, TTL_MS };
