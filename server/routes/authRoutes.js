const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const tokens = require('../lib/tokens');
const { claim: claimOnce } = require('../lib/singleUse');
const { requireAuth } = require('../middleware/auth');
const User = require('../models/User');
const Profile = require('../models/Profile');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { rateLimit } = require('../middleware/rateLimit');

const router = express.Router();

// Brute-force protection. Limits live in lib/authLimits.js so they are tested and tuned in one place.
const { loginLimiters, signupLimiters, forgotLimiters, resetLimiters } = require('../lib/authLimits');
const loginLimiter = loginLimiters();
const signupLimiter = signupLimiters();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const session = require('../lib/session');
/** Website in cookie mode (X-Session: cookie): set the httpOnly cookie and leave the token OUT of the response body. Phone and scripts get the token as before. */
function sendSession(req, res, status, user) {
  if (session.enabled() && req.headers['x-session'] === 'cookie') { session.issue(res, tokens.signSession(user, { days: tokens.COOKIE_DAYS })); return res.status(status).json({ success: true, user: publicUser(user), session: 'cookie' }); }
  return res.status(status).json({ success: true, token: tokens.signSession(user), user: publicUser(user) });
}

// A real bcrypt hash used to burn the same CPU time when the email doesn't exist.
let dummyHash = null;
const getDummyHash = async () => dummyHash || (dummyHash = await bcrypt.hash('flexfit-dummy-password', 12));

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, emailVerified: u.emailVerified === true });

router.post('/signup', signupLimiter, wrap(async (req, res) => {
  const name = v.string(req.body?.name, 'name', { max: 100, required: true });
  const email = v.string(req.body?.email, 'email', { max: 254, required: true }).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address', 'EMAIL_INVALID');
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters', 'PASSWORD_TOO_SHORT');
  if (password.length > 128) throw new HttpError(400, 'Password must be at most 128 characters', 'PASSWORD_TOO_LONG');
  // Age gate: FlexFit is for adults (weight-loss coaching is not safe for growing bodies, and children's data needs a parent's consent we do not collect).
  if (req.body?.ageConfirmed !== true) throw new HttpError(400, 'Please confirm that you are 18 or older. FlexFit is for adults.', 'AGE_CONFIRMATION_REQUIRED');
  // (A bounded trade-off: a taken address answers 409 so a person can tell they already have an account. Sign-ups are limited per network, which caps how fast this can be probed.)
  if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN');

  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12), adultConfirmedAt: new Date(), emailVerified: false });
  // Every new account starts clean and goes through first-run onboarding.
  await Profile.create({ userId: user._id, name: user.name, onboarded: false });
  startEmailVerification(user);   // not awaited: signing up never waits for (or fails because of) the mail

  sendSession(req, res, 201, user);
}));

router.post('/login', loginLimiter, wrap(async (req, res) => {
  const email = v.string(req.body?.email, 'email', { max: 254 }).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = email ? await User.findOne({ email }) : null;
  // Always run a bcrypt comparison so response time doesn't reveal whether the email exists.
  const hash = user ? user.passwordHash : await getDummyHash();
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok) throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');

  sendSession(req, res, 200, user);
}));

// Sign out. The httpOnly cookie cannot be removed by page scripts, so the server removes it. The token itself is also revoked on the server
// (by its id), so a copy that leaked stops working at once; the person's other devices stay signed in.
router.post('/logout', wrap(async (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : session.parseCookies(req.headers.cookie)[session.SESSION];
  try {
    const p = token ? tokens.verifySession(token) : null;
    if (p && p.jti && sessionGuard.dbReady()) {
      await User.updateOne({ _id: p.sub }, { $push: { revokedTokens: { $each: [{ jti: p.jti, exp: new Date(p.exp * 1000) }], $slice: -50 } } });
      sessionGuard.markRevoked(p.sub, p.jti);
    }
  } catch { /* an invalid or expired token needs no revoking */ }
  session.clear(res);
  res.json({ success: true });
}));

// Google sign-in hand-over: the redirect carries a 60-second ONE-TIME code (never the real token). The app / page swaps it here, and must also
// prove it is the one that started the sign-in by sending the PKCE `verifier` whose SHA-256 was given at the start. Another app that merely
// intercepts the redirect (a custom-scheme redirect can be claimed by any app) has the code but not the verifier, so it gets nothing.
router.post('/exchange', wrap(async (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const verifier = typeof req.body?.verifier === 'string' ? req.body.verifier : '';
  let p; try { p = tokens.verifyPurpose(code, 'google-exchange'); if (!p.jti) throw new Error('bad'); } catch { throw new HttpError(400, 'This sign-in link expired. Please try again.', 'GOOGLE_LINK_EXPIRED'); }
  if (!p.challenge || verifier.length < 43 || verifier.length > 128) throw new HttpError(400, 'This sign-in could not be verified. Please try again.', 'GOOGLE_SIGNIN_UNVERIFIED');
  const want = Buffer.from(String(p.challenge)); const got = Buffer.from(crypto.createHash('sha256').update(verifier).digest('base64url'));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new HttpError(400, 'This sign-in could not be verified. Please try again.', 'GOOGLE_SIGNIN_UNVERIFIED');
  if (!(await claimOnce(`gx:${p.jti}`, Number(p.exp) * 1000))) throw new HttpError(400, 'This sign-in link was already used. Please try again.', 'GOOGLE_LINK_USED');
  const user = await User.findById(p.sub);
  if (!user) throw new HttpError(400, 'Account not found');
  const viaCookie = session.enabled() && req.headers['x-session'] === 'cookie';
  if (viaCookie) { session.issue(res, tokens.signSession(user, { days: tokens.COOKIE_DAYS })); return res.json({ success: true, user: publicUser(user), session: 'cookie' }); }
  return res.json({ success: true, token: tokens.signSession(user), user: publicUser(user) });
}));

// ---------------------------------------------------------------- password reset (emailed 8-character code)
const mailer = () => require('../lib/mailer'); // loaded on first password-reset use
const sendMail = (...a) => mailer().sendMail(...a);
const mailStatus = (...a) => mailer().mailStatus(...a);
const sessionGuard = require('../lib/sessionGuard');
const { ALPHABET, hashCode } = require('../lib/resetCode'); // no 0/O/1/I in the alphabet, to avoid typos
const forgotLimiter = forgotLimiters();
const resetLimiter = resetLimiters();

router.post('/forgot', forgotLimiter, wrap(async (req, res) => {
  const email = v.string(req.body?.email, 'email', { max: 200, required: true }).toLowerCase();
  // If the server has no way to send email, say so plainly. This does not depend on whether the account exists,
  // so it reveals nothing — and it stops the screen from claiming "code sent" when nothing could ever arrive.
  if (process.env.NODE_ENV === 'production' && !mailStatus().ready) {
    console.error('forgot-password requested but no mail provider is configured (see docs/SETUP_V5.md)');
    throw new HttpError(503, 'Password-reset email is not set up on the server yet. Ask the app owner to finish the email setup.', 'MAIL_NOT_SET_UP');
  }
  const user = await User.findOne({ email });
  if (user) {
    const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    user.resetCodeHash = hashCode(code);
    user.resetExpires = new Date(Date.now() + 30 * 60_000);
    user.resetAttempts = 0;
    await user.save();
    // The mail is sent WITHOUT making the answer wait. Waiting made an existing account answer slower than an unknown one (a timing
    // leak that reveals who is registered). A failure is logged for the owner; the person can simply ask for a new code.
    Promise.resolve().then(() => sendMail({ to: user.email, subject: 'Your FlexFit password reset code', text: `Your FlexFit reset code is ${code}\n\nIt expires in 30 minutes. If you did not ask for this, you can ignore this email.` }))
      .catch((e) => console.error('mail error (password reset):', e && e.message));
  }
  // Same answer whether or not the account exists, so this can't be used to find registered emails.
  res.json({ success: true, message: 'If that email is registered, a reset code has been sent.' });
}));

router.post('/reset', resetLimiter, wrap(async (req, res) => {
  const email = v.string(req.body?.email, 'email', { max: 200, required: true }).toLowerCase();
  const code = v.string(req.body?.code, 'code', { max: 20, required: true }).toUpperCase().replace(/\s|-/g, '');
  const password = String(req.body?.newPassword || '');
  if (password.length < 8 || password.length > 128) throw new HttpError(400, 'Password must be 8–128 characters', 'PASSWORD_LENGTH');
  const bad = new HttpError(400, 'That code is invalid or has expired. Request a new one.', 'CODE_INVALID');

  const user = await User.findOne({ email }).select('+resetCodeHash +resetExpires +resetAttempts');
  if (!user || !user.resetCodeHash || !user.resetExpires || user.resetExpires < new Date()) throw bad;
  if (user.resetAttempts >= 5) { user.resetCodeHash = null; user.resetExpires = null; await user.save(); throw bad; }
  const a = Buffer.from(hashCode(code)); const b = Buffer.from(user.resetCodeHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { user.resetAttempts += 1; await user.save(); throw bad; }

  user.passwordHash = await bcrypt.hash(password, 12);
  user.passwordChangedAt = new Date();
  user.passwordIsPlaceholder = false;
  user.resetCodeHash = null; user.resetExpires = null; user.resetAttempts = 0;
  user.emailVerified = true;   // the code was read from that mailbox, so the address is proven
  await user.save();
  sessionGuard.forget(user._id);   // every older sign-in stops working now, not after the cache expires
  res.json({ success: true, message: 'Password updated. You can sign in now.' });
}));

// ---------------------------------------------------------------- email verification (emailed 8-character code, typed in the app)
// Proves the person controls the address. Until then: no weekly / backup emails, no admin rights, and Google sign-in will not link to the account.
const verifyHash = (code) => crypto.createHash('sha256').update(`verify|${code}|${process.env.JWT_SECRET}`).digest('hex');
const makeCode = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const verifyLimiter = rateLimit({ windowMs: 60 * 60_000, max: 10, keyFn: (req) => `verify|${req.user?.id || req.ip}`, message: 'Too many attempts. Please wait a while.' });
const resendLimiter = rateLimit({ windowMs: 60 * 60_000, max: 3, keyFn: (req) => `verify-send|${req.user?.id || req.ip}`, message: 'A code was sent recently. Please check your email, or wait before asking again.' });

/** Makes a new code, stores its hash and mails it. Never throws (a failure is logged; the person can ask for another). */
function startEmailVerification(user) {
  const code = makeCode();
  const doc = user.constructor.updateOne({ _id: user._id }, { $set: { verifyCodeHash: verifyHash(code), verifyExpires: new Date(Date.now() + 30 * 60_000), verifyAttempts: 0 } });
  return Promise.resolve(doc)
    .then(() => sendMail({ to: user.email, subject: 'Verify your FlexFit email', text: `Your FlexFit verification code is ${code}\n\nIt expires in 30 minutes. If you did not create a FlexFit account, you can ignore this email.` }))
    .catch((e) => console.error('mail error (email verification):', e && e.message));
}

router.post('/resend-verification', requireAuth, resendLimiter, wrap(async (req, res) => {
  const user = await User.findById(req.user.id).select('name email emailVerified');
  if (!user) throw new HttpError(404, 'Account not found');
  if (user.emailVerified) return res.json({ success: true, emailVerified: true });
  if (process.env.NODE_ENV === 'production' && !mailStatus().ready) throw new HttpError(503, 'Email is not set up on the server yet. Ask the app owner to finish the email setup.', 'MAIL_NOT_SET_UP');
  await startEmailVerification(user);
  res.json({ success: true, message: 'A verification code was sent to your email.' });
}));

router.post('/verify-email', requireAuth, verifyLimiter, wrap(async (req, res) => {
  const code = v.string(req.body?.code, 'code', { max: 20, required: true }).toUpperCase().replace(/\s|-/g, '');
  const bad = new HttpError(400, 'That code is invalid or has expired. Ask for a new one.', 'CODE_INVALID');
  const user = await User.findById(req.user.id).select('+verifyCodeHash +verifyExpires +verifyAttempts');
  if (!user) throw new HttpError(404, 'Account not found');
  if (user.emailVerified) return res.json({ success: true, emailVerified: true });
  if (!user.verifyCodeHash || !user.verifyExpires || user.verifyExpires < new Date()) throw bad;
  if (user.verifyAttempts >= 5) { user.verifyCodeHash = null; user.verifyExpires = null; await user.save(); throw bad; }
  const a = Buffer.from(verifyHash(code)); const b = Buffer.from(user.verifyCodeHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { user.verifyAttempts += 1; await user.save(); throw bad; }
  user.emailVerified = true; user.verifyCodeHash = null; user.verifyExpires = null; user.verifyAttempts = 0;
  await user.save();
  res.json({ success: true, emailVerified: true, message: 'Email verified. Thank you.' });
}));

module.exports = router;
module.exports.startEmailVerification = startEmailVerification;
