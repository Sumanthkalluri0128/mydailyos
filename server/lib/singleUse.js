// "This token may be used once." claim(jti, expiresAtMs) is true for the first caller and false for everyone after, atomically.
// Backed by MongoDB (unique index) so it holds with more than one server instance; falls back to memory when no database is connected (unit tests).
const memory = new Map();

function sweep(now) { for (const [k, t] of memory) if (t <= now) memory.delete(k); }

async function claim(jti, expiresAtMs, { now = Date.now() } = {}) {
  const id = String(jti || '');
  if (!id) return false;
  const until = Math.max(Number(expiresAtMs) || 0, now + 60_000);
  let ready = false;
  try { ready = require('mongoose').connection.readyState === 1; } catch { ready = false; }
  if (!ready) {
    sweep(now);
    if (memory.has(id)) return false;
    memory.set(id, until);
    return true;
  }
  try {
    await require('../models/UsedToken').create({ jti: id, expiresAt: new Date(until) });
    return true;
  } catch (e) {
    if (e && (e.code === 11000 || /E11000/.test(String(e.message)))) return false;
    throw e;
  }
}

module.exports = { claim, _memory: memory };
