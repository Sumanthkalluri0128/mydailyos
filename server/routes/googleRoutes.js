// "Continue with Google" sign-in (creates/links the account by verified Google email).
//
// Flow (works for the mobile app and the website, no native Google SDK needed):
//   client asks for /start  ->  system browser  ->  Google account chooser  ->  /callback on this server
//   ->  we redirect back to the app (flexfit://…) or the website with a FlexFit session token.
//
// Only identity scopes (openid/email/profile) are requested and nothing from Google is stored except the
// Google account id, so there is no refresh token, no Drive/Sheets access and no Google app review needed.
const express = require('express');
const crypto = require('crypto');
const tokens = require('../lib/tokens');
const session = require('../lib/session');
const sessionGuard = require('../lib/sessionGuard');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Profile = require('../models/Profile');
const { wrap, HttpError } = require('../lib/http');
const { rateLimit } = require('../middleware/rateLimit');
const g = require('../lib/googleClient');
const { gmailVariantRegex } = require('../lib/emailMatch');

/** Only ever redirect back to our own app (custom scheme) or to an allowed web origin — never an arbitrary URL. */
function safeReturnTo(raw, allowedOrigins = []) {
  try {
    const u = new URL(String(raw));
    if (u.protocol === 'flexfit:' || u.protocol === 'exp:') return u.toString();
    const origin = u.origin;
    if ((u.protocol === 'https:' || u.protocol === 'http:') && allowedOrigins.includes(origin)) return u.toString();
  } catch { /* fall through */ }
  return null;
}

function redirectWith(returnTo, params) {
  const u = new URL(returnTo);
  const target = u.protocol === 'http:' || u.protocol === 'https:' ? 'hash' : 'query';
  const sp = new URLSearchParams(target === 'hash' ? u.hash.replace(/^#/, '') : u.search.replace(/^\?/, ''));
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  if (target === 'hash') u.hash = sp.toString(); else u.search = sp.toString();
  return u.toString();
}

function createGoogleRouter({ allowedOrigins = [] } = {}) {
  const router = express.Router();
  const limiter = rateLimit({ windowMs: 15 * 60_000, max: 30, message: 'Too many Google requests. Please wait a few minutes.' });

  const redirectUri = (req) => process.env.GOOGLE_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/google/callback`;
  const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
  const signState = (payload) => tokens.signPurpose('google-oauth', { nonce: crypto.randomBytes(8).toString('hex'), ...payload }, '10m');
  const BIND = 'mdos_oauth';
  const bindCookie = (res, nonce) => res.cookie(BIND, nonce, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 10 * 60_000, path: '/api/google' });

  // Public: lets login screens hide the Google button when the server isn't set up for it.
  router.get('/config', (req, res) => res.json({ success: true, available: g.configured() }));

  // Public: start "Continue with Google" (the client opens this URL in a browser).
  router.get('/start', limiter, wrap(async (req, res) => {
    const returnTo = safeReturnTo(req.query.returnTo, allowedOrigins);
    if (!returnTo) throw new HttpError(400, 'Invalid returnTo');
    // PKCE: the app sends the SHA-256 (base64url) of a secret it keeps; only that app can later redeem the one-time code.
    const challenge = String(req.query.challenge || '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return res.redirect(redirectWith(returnTo, { google: 'error', reason: 'Please update the app to sign in with Google.' }));
    if (!g.configured()) return res.redirect(redirectWith(returnTo, { google: 'error', reason: 'Google sign-in is not set up on the server yet.' }));
    // Bind the sign-in to THIS browser: a login-CSRF link opened in someone else's browser has no matching cookie, so the callback refuses it.
    const nonce = crypto.randomBytes(16).toString('hex');
    bindCookie(res, nonce);
    const state = signState({ returnTo, challenge, bind: sha(nonce), age18: String(req.query.age18 || '') === '1' });
    res.redirect(g.buildAuthUrl({ clientId: process.env.GOOGLE_CLIENT_ID, redirectUri: redirectUri(req), state }));
  }));

  // Public: Google redirects here.
  router.get('/callback', wrap(async (req, res) => {
    let st;
    try { st = tokens.verifyPurpose(String(req.query.state || ''), 'google-oauth'); }
    catch { return res.status(400).send('This sign-in link expired. Please go back to FlexFit and try again.'); }
    const nonceCookie = session.parseCookies(req.headers.cookie)[BIND];
    res.clearCookie(BIND, { path: '/api/google' });
    if (!nonceCookie || !st.bind || sha(nonceCookie) !== st.bind) return res.status(400).send('This sign-in was not started in this browser. Please go back to FlexFit and try again.');
    const returnTo = safeReturnTo(st.returnTo, allowedOrigins);
    if (!returnTo) return res.status(400).send('Invalid return address.');
    const back = (params) => res.redirect(redirectWith(returnTo, { google: params.google || 'error', ...params }));

    if (req.query.error) return back({ google: 'cancelled', reason: String(req.query.error).slice(0, 80) });
    try {
      if (!g.configured()) return back({ reason: 'Google sign-in is not set up on the server yet.' });
      const googleTokens = await g.exchangeCode({ code: String(req.query.code || ''), clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: redirectUri(req) });
      const info = await g.getUserInfo(googleTokens.access_token);
      if (!info.email || info.email_verified === false) return back({ reason: 'Your Google email is not verified.' });
      const email = String(info.email).toLowerCase();

      // Same person, same data: match by Google account id, then by the exact email, then by any other spelling of the same
      // Gmail mailbox (dots / +tags). Only when none match do we create a new account.
      let user = await User.findOne({ googleId: info.sub });
      let candidate = user ? null : await User.findOne({ email });
      if (!user && !candidate) {
        const rx = gmailVariantRegex(email);
        if (rx) {
          const hits = await User.find({ email: rx }).sort({ createdAt: 1 }).limit(2);
          if (hits.length === 1) candidate = hits[0]; // exactly one candidate -> unambiguous; two or more -> don't guess
        }
      }
      let created = false;
      if (candidate) {
        user = candidate;
        // Google has just proved this person controls the mailbox. An account whose address was never verified may have been made by someone
        // else using this address (pre-hijacking), and that person may know its password. So the password is replaced and every older sign-in
        // is killed before the account is handed over; the real owner can set a new password with "Forgot password".
        if (user.emailVerified !== true) {
          user.passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
          user.passwordChangedAt = new Date();
          user.passwordIsPlaceholder = true;
          user.emailVerified = true;
          sessionGuard.forget(user._id);
        }
      }
      if (!user) {
        // A new account needs the age confirmation made before the Google button (it travels in the signed state).
        if (st.age18 !== true) return back({ reason: 'Please confirm that you are 18 or older, then try Google again.' });
        user = await User.create({ name: info.name || email.split('@')[0], email, emailVerified: true, adultConfirmedAt: new Date(), passwordIsPlaceholder: true, passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12) });
        await Profile.create({ userId: user._id, name: user.name, onboarded: false });
        created = true;
      }
      if (user.googleId !== info.sub) user.googleId = info.sub;
      if (user.isModified()) await user.save();

      // The redirect carries only a 60-second one-time code bound to the app's PKCE challenge: never the real token, on any platform.
      const code = tokens.signPurpose('google-exchange', { jti: crypto.randomBytes(12).toString('hex'), sub: user._id.toString(), challenge: st.challenge }, '60s');
      // `existing=1` lets the app say "your data is here" instead of starting onboarding for someone who already has an account.
      return back({ google: 'ok', code, email: user.email, existing: created ? '' : '1' });
    } catch (e) {
      console.error('google callback error:', e.message);
      return back({ reason: e instanceof g.GoogleError ? e.message : 'Google sign-in failed. Please try again.' });
    }
  }));

  return router;
}

module.exports = { createGoogleRouter, safeReturnTo, redirectWith };
