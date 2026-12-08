const session = require('../lib/session');
const guard = require('../lib/sessionGuard');
const tokens = require('../lib/tokens');

/** Who is asking? An Authorization header (phone, scripts) wins; otherwise the httpOnly session cookie (website). */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : null;
  const cookies = session.parseCookies(req.headers.cookie);
  const cookieToken = !bearer && session.enabled() ? cookies[session.SESSION] : null;
  const token = bearer || cookieToken;
  if (!token) return res.status(401).json({ success: false, message: 'Authentication required' });
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ success: false, message: 'Server is not configured (missing JWT_SECRET)' });
  }
  // A cookie is sent by the browser on its own, so a write that relies on it must pass the CSRF check.
  if (cookieToken && !session.csrfOk(req, (req.app && req.app.locals && req.app.locals.allowedOrigins) || [])) {
    return res.status(403).json({ success: false, message: 'Request blocked (missing or wrong security token). Reload the page and try again.' });
  }
  // Pinned algorithm, and only a genuine SESSION token: an unsubscribe / download / Google hand-over token never signs anyone in.
  let payload;
  try { payload = tokens.verifySession(token); } catch (e) { return res.status(401).json({ success: false, message: 'Invalid or expired session' }); }
  const reject = () => res.status(401).json({ success: false, message: 'Invalid or expired session' });
  const accept = () => {
    req.user = { id: payload.sub, email: payload.email, jti: payload.jti, exp: payload.exp };
    // Sliding session: use the app after a day and the token is renewed, so an active person is never signed out, an idle one is after the lifetime
    // (14 days on the website, 30 on the phone). The website gets a fresh cookie; the phone gets the new token in X-Refreshed-Token.
    if (payload.iat && Math.floor(Date.now() / 1000) - payload.iat > session.RENEW_AFTER_S) {
      if (cookieToken) session.issue(res, tokens.renewSession(payload, { days: tokens.COOKIE_DAYS }));
      else if (bearer) res.setHeader('X-Refreshed-Token', tokens.renewSession(payload, { days: tokens.SESSION_DAYS }));
    }
    next();
  };
  // A token signed before the last password change / reset, signed out on purpose, or belonging to a deleted account is dead.
  // Answered from a short cache when possible (no wait at all).
  const verdictOf = (entry) => guard.verdict(entry, payload);
  const cached = guard.peekEntry(String(payload.sub));
  if (cached !== undefined) return verdictOf(cached) === 'ok' ? accept() : reject();
  if (!guard.dbReady()) return accept();
  guard.entryOf(String(payload.sub), guard.loadFromDb).then((entry) => {
    if (entry === undefined) return accept();   // the database cannot be read right now: the route's own query will report that
    return verdictOf(entry) === 'ok' ? accept() : reject();
  }, () => accept());
}

module.exports = { requireAuth };
