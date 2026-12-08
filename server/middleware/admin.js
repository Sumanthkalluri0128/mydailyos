// Admin-only routes: allowed when the account's email is listed in the ADMIN_EMAILS environment variable (comma separated) AND that email is VERIFIED.
// With the variable empty or missing, nobody is an admin and these routes answer 403.
// The email is read from the database, never from the sign-in token: an address nobody has proved they own cannot be claimed as an admin account
// (someone could otherwise sign up with the admin's address before the admin did).
const { requireAuth } = require('./auth');

const admins = () => String(process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isAdminEmail = (email) => !!email && admins().includes(String(email).toLowerCase());

function requireAdmin(req, res, next) {
  requireAuth(req, res, async () => {
    try {
      const u = await require('../models/User').findById(req.user.id).select('email emailVerified').lean();
      if (!u || u.emailVerified !== true || !isAdminEmail(u.email)) return res.status(403).json({ success: false, message: 'Admins only' });
      req.user.email = u.email;
      return next();
    } catch (e) { return next(e); }
  });
}
module.exports = { requireAdmin, isAdminEmail };
