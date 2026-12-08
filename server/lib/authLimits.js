// Rate limits for the sign-in routes. Much stricter than the global 400 requests a minute per IP.
// Each route gets TWO limiters chained together: one per person (IP + email: stops guessing one account)
// and one per IP (stops one machine trying many accounts, and mass sign-ups).
const { rateLimit } = require('../middleware/rateLimit');

// Many real people share ONE public address on Indian mobile networks (carrier-grade NAT), so the per-address ceilings are generous; what really
// protects an account is the per-person key (address + email) and the per-account ceilings below.
//   perAccount  : all addresses together, one account. High enough that a victim cannot be locked out by a few requests, low enough to slow
//                 a spread-out guessing attack to a crawl. (Per-email-only limits on the recovery routes were removed: an attacker could
//                 use up a victim's allowance and stop them recovering their own account.)
const LIMITS = {
  login:  { perEmail: { windowMs: 15 * 60_000, max: 5 },  perIp: { windowMs: 15 * 60_000, max: 60 }, perAccount: { windowMs: 60 * 60_000, max: 40 } },
  signup: { perIp:    { windowMs: 60 * 60_000, max: 20 }, perIpDay: { windowMs: 24 * 60 * 60_000, max: 100 } },
  forgot: { perEmail: { windowMs: 60 * 60_000, max: 3 },  perIp: { windowMs: 60 * 60_000, max: 30 }, perAccount: { windowMs: 60 * 60_000, max: 12 } },
  reset:  { perIp:    { windowMs: 15 * 60_000, max: 30 }, perEmail: { windowMs: 60 * 60_000, max: 10 } },
};
// Tests that sign up many times from one address set AUTH_LIMITS_SCALE (for example 100) before loading the app. Never set it in production.
const scaled = (o) => { const k = Number(process.env.AUTH_LIMITS_SCALE) || 1; return k === 1 ? o : { ...o, max: Math.round(o.max * k) }; };
const emailOf = (req) => String(req.body?.email || '').trim().toLowerCase();

/** Runs several limiters in order; stops at the first one that answers 429. */
function chain(list) {
  const mw = (req, res, next) => {
    let i = 0;
    const step = () => { if (res.headersSent) return; const f = list[i++]; if (!f) return next(); f(req, res, step); };
    step();
  };
  mw.reset = () => list.forEach((l) => l.reset && l.reset());
  return mw;
}

const loginLimiters = (L = LIMITS.login) => chain([
  rateLimit({ ...scaled(L.perIp), keyFn: (req) => `login-ip|${req.ip}`, message: 'Too many sign-in attempts from this network. Please wait a few minutes and try again.' }),
  rateLimit({ ...scaled(L.perAccount), keyFn: (req) => `login-acct|${emailOf(req)}`, message: 'Too many sign-in attempts for this account. Please wait a while, or use Forgot password.' }),
  rateLimit({ ...scaled(L.perEmail), keyFn: (req) => `login|${req.ip}|${emailOf(req)}`, message: 'Too many login attempts. Please wait a few minutes and try again.' }),
]);
const signupLimiters = (L = LIMITS.signup) => chain([
  rateLimit({ ...scaled(L.perIp), keyFn: (req) => `signup|${req.ip}`, message: 'Too many sign-ups from this network. Please try again in an hour.' }),
  rateLimit({ ...scaled(L.perIpDay), keyFn: (req) => `signup-day|${req.ip}`, message: 'Too many sign-ups from this network today. Please try again tomorrow.' }),
]);
const forgotLimiters = (L = LIMITS.forgot) => chain([
  rateLimit({ ...scaled(L.perIp), keyFn: (req) => `forgot-ip|${req.ip}`, message: 'Too many reset requests from this network. Please wait before trying again.' }),
  rateLimit({ ...scaled(L.perEmail), keyFn: (req) => `forgot|${req.ip}|${emailOf(req)}`, message: 'Too many reset requests. Please wait before trying again.' }),
  rateLimit({ ...scaled(L.perAccount), keyFn: (req) => `forgot-acct|${emailOf(req)}`, message: 'Too many reset requests. Please wait before trying again.' }),
]);
const resetLimiters = (L = LIMITS.reset) => chain([
  rateLimit({ ...scaled(L.perIp), keyFn: (req) => `reset-ip|${req.ip}`, message: 'Too many attempts. Please wait a few minutes.' }),
  rateLimit({ ...scaled(L.perEmail), keyFn: (req) => `reset|${req.ip}|${emailOf(req)}`, message: 'Too many attempts for this account. Please wait a while.' }),
]);

module.exports = { LIMITS, chain, loginLimiters, signupLimiters, forgotLimiters, resetLimiters };
