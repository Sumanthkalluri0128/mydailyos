// ONE place that signs and checks tokens, so every check is strict in the same way:
//   - the algorithm is pinned (HS256): a token can never choose its own, or "none"
//   - a SESSION token (signs you in) is never accepted from a purpose token (unsubscribe link, Google hand-over code, download link...)
//     and a purpose token is never accepted for another purpose. All of them share one secret, so without this a 400-day unsubscribe
//     link would work as a full sign-in.
//   - every session token carries a unique id (jti) so a single sign-out can revoke exactly that token.
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');

const ALGORITHMS = ['HS256'];
const SESSION_DAYS = 30;          // phone and scripts (Authorization header)
const COOKIE_DAYS = 14;           // website cookie: the token and the cookie now live exactly as long

const secretOf = () => process.env.JWT_SECRET;

/** A sign-in token for this person. `days` defaults to the phone lifetime; the website cookie passes COOKIE_DAYS. */
function signSession(user, { days = SESSION_DAYS } = {}) {
  const id = String(user._id || user.id);
  return jwt.sign({ sub: id, email: user.email }, secretOf(), { algorithm: 'HS256', expiresIn: `${days}d`, jwtid: crypto.randomUUID() });
}

/** Re-issue for the same person (sliding sessions). Keeps the lifetime asked for. */
function renewSession(payload, { days = SESSION_DAYS } = {}) {
  return jwt.sign({ sub: String(payload.sub), email: payload.email }, secretOf(), { algorithm: 'HS256', expiresIn: `${days}d`, jwtid: crypto.randomUUID() });
}

/** Throws unless this is a genuine session token. */
function verifySession(token) {
  const p = jwt.verify(String(token || ''), secretOf(), { algorithms: ALGORITHMS });
  if (!p || typeof p !== 'object' || p.purpose || !p.sub) throw new Error('not a session token');
  return p;
}

function signPurpose(purpose, payload, expiresIn, secret = secretOf()) {
  return jwt.sign({ ...payload, purpose }, secret, { algorithm: 'HS256', expiresIn });
}

/** Throws unless the token was made for exactly this purpose. */
function verifyPurpose(token, purpose, secret = secretOf()) {
  const p = jwt.verify(String(token || ''), secret, { algorithms: ALGORITHMS });
  if (!p || typeof p !== 'object' || p.purpose !== purpose) throw new Error(`not a ${purpose} token`);
  return p;
}

module.exports = { ALGORITHMS, SESSION_DAYS, COOKIE_DAYS, signSession, renewSession, verifySession, signPurpose, verifyPurpose };
