// "Is this token older than the last password change?" A token signed before the password was changed or reset is dead.
// The check is cheap: one lean, single-field read per person, remembered for a short time (TTL_MS). The routes that change a
// password call forget(userId) so the change takes effect on this server at once; other servers catch up within the TTL.
const TTL_MS = 30_000;
const MAX = 5000;
const cache = new Map();   // userId -> { at: ms | null | GONE, revoked: [jti], until: ms }
/** The account does not exist any more (deleted). Every token it ever had is dead. */
const GONE = 'gone';

/** Pure rule. iat is whole seconds, changedAt is a Date / ms. A token issued in the same second as the change is allowed
 *  (the fresh token that change-password / sign-in hands back), anything earlier is not. */
function staleToken(iat, changedAt) {
  if (!changedAt) return false;
  const changed = Math.floor(new Date(changedAt).getTime() / 1000);
  if (!Number.isFinite(changed)) return false;
  if (!Number.isFinite(iat)) return true;     // an old token with no issue time cannot be shown to be newer than the change
  return iat < changed;
}

function remember(userId, at, now, revoked = []) {
  if (cache.size >= MAX) cache.delete(cache.keys().next().value);
  cache.set(userId, { at, revoked, until: now + TTL_MS });
}
/** Cached value, or undefined when unknown / expired. */
function peek(userId, now = Date.now()) {
  const c = cache.get(userId);
  return c && c.until > now ? c.at : undefined;
}
/** Cached { at, revoked } or undefined. */
function peekEntry(userId, now = Date.now()) {
  const c = cache.get(userId);
  return c && c.until > now ? c : undefined;
}
function forget(userId) { if (userId === undefined) cache.clear(); else cache.delete(String(userId)); }
/** The account was deleted: refuse its tokens from this instant on this server (other servers catch up within the TTL). */
function markGone(userId, now = Date.now()) { remember(String(userId), GONE, now, []); }
/** One token was signed out: refuse it at once on this server. */
function markRevoked(userId, jti, now = Date.now()) {
  const id = String(userId); const c = cache.get(id);
  if (c && c.until > now) { if (jti && !c.revoked.includes(jti)) c.revoked.push(jti); return; }
  remember(id, null, now, jti ? [jti] : []);   // not cached yet: the next real read adds the persisted list
}

/** What a loader may answer: a date / ms / null (older shape), GONE, undefined (cannot tell), or { at, revoked } (the current shape). */
function normalize(raw) {
  if (raw === undefined) return undefined;
  if (raw === GONE) return { at: GONE, revoked: [] };
  if (raw && typeof raw === 'object' && !(raw instanceof Date) && 'at' in raw) {
    const at = raw.at === GONE ? GONE : raw.at ? new Date(raw.at).getTime() : null;
    return { at, revoked: Array.isArray(raw.revoked) ? raw.revoked : [] };
  }
  return { at: raw ? new Date(raw).getTime() : null, revoked: [] };
}

/** Cache-first read of everything the guard knows about this person. `load` may throw; undefined means it could not tell (nothing is remembered). */
async function entryOf(userId, load, now = Date.now()) {
  const hit = peekEntry(userId, now);
  if (hit) return hit;
  const e = normalize(await load(userId));
  if (e === undefined) return undefined;
  remember(userId, e.at, now, e.revoked);
  return cache.get(userId);
}

/** Look the date up (cache first). `load` returns the passwordChangedAt or null; it may throw. Returns undefined when it cannot tell, GONE when the account is gone. */
async function changedAtOf(userId, load, now = Date.now()) {
  const e = await entryOf(userId, load, now);
  return e === undefined ? undefined : e.at;
}

/** The verdict for one token against what the guard knows: 'ok' | 'stale' (before a password change) | 'revoked' (signed out) | 'gone' (account deleted). */
function verdict(entry, payload) {
  if (!entry) return 'ok';
  if (entry.at === GONE) return 'gone';
  if (payload && payload.jti && entry.revoked.includes(payload.jti)) return 'revoked';
  if (staleToken(payload && payload.iat, entry.at)) return 'stale';
  return 'ok';
}

/** True when the database can answer right now. Not connected -> the guard steps aside (and the request stays synchronous). */
function dbReady() {
  try { return require('mongoose').connection.readyState === 1; } catch { return false; }
}

/** Default loader: lean + one field. Not connected -> undefined (the request itself will fail on its own; do not stall it for 10 s). */
async function loadFromDb(userId) {
  if (!dbReady()) return undefined;
  const User = require('../models/User');
  const u = await User.findById(userId).select('passwordChangedAt +revokedTokens').lean();
  if (!u) return GONE;                                      // the account was deleted: its tokens are dead
  const now = Date.now();
  return { at: u.passwordChangedAt || null, revoked: (u.revokedTokens || []).filter((r) => r && r.jti && new Date(r.exp).getTime() > now).map((r) => r.jti) };
}

module.exports = { staleToken, changedAtOf, entryOf, verdict, peek, peekEntry, forget, markGone, markRevoked, GONE, dbReady, loadFromDb, TTL_MS };
