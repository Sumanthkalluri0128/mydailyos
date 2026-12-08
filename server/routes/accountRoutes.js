const express = require('express');
const bcrypt = require('bcryptjs');
const tokens = require('../lib/tokens');
const session = require('../lib/session');
const sessionGuard = require('../lib/sessionGuard');
const User = require('../models/User');
const Food = require('../models/Food');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { wrap, HttpError } = require('../lib/http');
const { toCsv } = require('../lib/csv');
const v = require('../lib/validate');
const Profile = require('../models/Profile');
const FoodLog = require('../models/FoodLog');
const { buildHistory } = require('../lib/progress');
const { buildReportLines } = require('../lib/reportBuilder');
const buildPdf = (...a) => require('../lib/pdfReport').buildPdf(...a); // loaded on first PDF export
const { makeCode, hashCode } = require('../lib/resetCode');
const sendMail = (...a) => require('../lib/mailer').sendMail(...a); // loaded on first use, like authRoutes
const mailStatus = (...a) => require('../lib/mailer').mailStatus(...a);
const { dailyTarget, expectedEnergy, resolveTargets } = require('../lib/energy');
const { addDays, diffDays, todayUtc } = require('../lib/dates');

const router = express.Router();
router.use(requireAuth);

const PERSONAL_MODELS = [
  'Profile', 'WeightLog', 'WaterLog', 'Task', 'Habit', 'HabitLog', 'FoodLog', 'ActivityLog', 'WorkoutTemplate',
  'HealthLog', 'Fast', 'SavedMeal', 'MealPlan', 'Recipe', 'Goal', 'Collection', 'FoodPreference', 'PlanTemplate', 'FoodReport', 'CoachLock', 'CoachState', 'Medicine', 'MedLog', 'ShareLink', 'TrainingProgram', 'BodyPlanSession', 'LiftEntry', 'CustomPlanSet', 'Readiness', 'SyncRecord', 'SyncCounter', 'WorkoutPlanItem',
];

const passwordLimiter = rateLimit({
  windowMs: 15 * 60_000, max: 8, keyFn: (req) => `pw|${req.user?.id || req.ip}`,
  message: 'Too many password attempts. Please wait a few minutes.',
});
const exportLimiter = rateLimit({
  windowMs: 60 * 60_000, max: 20, keyFn: (req) => `export|${req.user?.id || req.ip}`,
  message: 'Too many exports. Please try again later.',
});

router.get('/me', wrap(async (req, res) => {
  const u = await User.findById(req.user.id).select('_id name email emailVerified createdAt googleId passwordIsPlaceholder').lean();
  if (!u) throw new HttpError(404, 'Account not found');
  // hasPassword is false only when we KNOW the password is a placeholder. googleLinked lets the app offer "Set a password" to older Google accounts too.
  res.json({ success: true, user: { _id: u._id, name: u.name, email: u.email, emailVerified: u.emailVerified, createdAt: u.createdAt, hasPassword: u.passwordIsPlaceholder !== true, googleLinked: typeof u.googleId === 'string' && u.googleId.length > 0 } });
}));

router.post('/change-password', passwordLimiter, wrap(async (req, res) => {
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (next.length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
  if (next.length > 128) throw new HttpError(400, 'New password must be at most 128 characters');

  const user = await User.findById(req.user.id);
  if (!user) throw new HttpError(404, 'Account not found');
  if (user.passwordIsPlaceholder === true) throw new HttpError(400, 'This account has no password yet. Use "Set a password" instead.', 'PASSWORD_NOT_SET');
  if (!(await bcrypt.compare(current, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect', 'CURRENT_PASSWORD_WRONG');
  if (current === next) throw new HttpError(400, 'Choose a password different from the current one');

  user.passwordHash = await bcrypt.hash(next, 12);
  user.passwordChangedAt = new Date();
  user.passwordIsPlaceholder = false;
  await user.save();
  sessionGuard.forget(user._id);   // every older sign-in stops working now, not after the cache expires
  // A fresh sign-in for THIS device (the phone reads the token; the website's cookie is renewed so this browser stays signed in). Every other device is signed out.
  const viaCookie = !(req.headers.authorization || '').startsWith('Bearer ') && session.enabled() && session.parseCookies(req.headers.cookie)[session.SESSION];
  const token = tokens.signSession(user, { days: viaCookie ? tokens.COOKIE_DAYS : tokens.SESSION_DAYS });
  if (viaCookie) session.issue(res, token);
  res.json({ success: true, message: 'Password updated', token });
}));

// ---------------------------------------------------------------- set a first password (Google accounts)
// An account made with Google has no password of its own, and deleting the account asks for one. Setting one needs proof beyond the session
// (a stolen session must not be able to add a password and then delete the account), so a code is emailed to the account's address, exactly
// as "Forgot password" does, but without leaving the app. Only accounts linked to Google can use it; everyone else uses Change password.
const setPwRequestLimiter = rateLimit({ windowMs: 60 * 60_000, max: 3, keyFn: (req) => `setpw-send|${req.user?.id || req.ip}`, message: 'A code was sent recently. Please check your email, or wait before asking again.' });
const setPwLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, keyFn: (req) => `setpw|${req.user?.id || req.ip}`, message: 'Too many attempts. Please wait a few minutes.' });
const linkedToGoogle = (u) => typeof u?.googleId === 'string' && u.googleId.length > 0;

router.post('/set-password/request', setPwRequestLimiter, wrap(async (req, res) => {
  const user = await User.findById(req.user.id).select('+resetCodeHash +resetExpires +resetAttempts');
  if (!user) throw new HttpError(404, 'Account not found');
  if (!linkedToGoogle(user)) throw new HttpError(400, 'This account already has a password. Use "Change password".', 'NOT_A_GOOGLE_ACCOUNT');
  if (process.env.NODE_ENV === 'production' && !mailStatus().ready) throw new HttpError(503, 'Email is not set up on the server yet. Ask the app owner to finish the email setup.', 'MAIL_NOT_SET_UP');
  const code = makeCode();
  user.resetCodeHash = hashCode(code); user.resetExpires = new Date(Date.now() + 30 * 60_000); user.resetAttempts = 0;
  await user.save();
  Promise.resolve().then(() => sendMail({ to: user.email, subject: 'Your FlexFit code to set a password', text: `Your FlexFit code is ${code}\n\nIt expires in 30 minutes. If you did not ask for this, you can ignore this email and nothing changes.` }))
    .catch((e) => console.error('mail error (set password):', e && e.message));
  res.json({ success: true, message: 'A code was sent to your email.' });
}));

router.post('/set-password', setPwLimiter, wrap(async (req, res) => {
  const code = v.string(req.body?.code, 'code', { max: 20, required: true }).toUpperCase().replace(/\s|-/g, '');
  const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (next.length < 8) throw new HttpError(400, 'New password must be at least 8 characters', 'PASSWORD_TOO_SHORT');
  if (next.length > 128) throw new HttpError(400, 'New password must be at most 128 characters', 'PASSWORD_TOO_LONG');
  const bad = new HttpError(400, 'That code is invalid or has expired. Ask for a new one.', 'CODE_INVALID');
  const user = await User.findById(req.user.id).select('+resetCodeHash +resetExpires +resetAttempts');
  if (!user) throw new HttpError(404, 'Account not found');
  if (!linkedToGoogle(user)) throw new HttpError(400, 'This account already has a password. Use "Change password".', 'NOT_A_GOOGLE_ACCOUNT');
  if (!user.resetCodeHash || !user.resetExpires || user.resetExpires < new Date()) throw bad;
  if (user.resetAttempts >= 5) { user.resetCodeHash = null; user.resetExpires = null; await user.save(); throw bad; }
  const a = Buffer.from(hashCode(code)); const b = Buffer.from(user.resetCodeHash);
  if (a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) { user.resetAttempts += 1; await user.save(); throw bad; }

  user.passwordHash = await bcrypt.hash(next, 12);
  user.passwordChangedAt = new Date();
  user.passwordIsPlaceholder = false;
  user.resetCodeHash = null; user.resetExpires = null; user.resetAttempts = 0;
  user.emailVerified = true;   // the code was read from that mailbox
  await user.save();
  sessionGuard.forget(user._id);   // every older sign-in stops working; this device gets a fresh one below
  const viaCookie = !(req.headers.authorization || '').startsWith('Bearer ') && session.enabled() && session.parseCookies(req.headers.cookie)[session.SESSION];
  const token = tokens.signSession(user, { days: viaCookie ? tokens.COOKIE_DAYS : tokens.SESSION_DAYS });
  if (viaCookie) session.issue(res, token);
  res.json({ success: true, message: 'Password set', token });
}));

// ---------------------------------------------------------------- export
async function collectExport(userId) {
  const load = (name, sort = { date: 1, createdAt: 1 }) => require(`../models/${name}`).find({ userId }).sort(sort).lean();
  const [user, profile, foodLogs, activityLogs, waterLogs, weightLogs, tasks, habits, habitLogs, templates, customFoods, healthLogs, fasts, goals, foodPrefs, planTemplates, coachState, medicines, medLogs, shareLinks, trainingPrograms, bodyPlanSessions, liftEntries, recipes, savedMeals, mealPlans] = await Promise.all([
    User.findById(userId).select('name email createdAt').lean(),
    load('Profile', {}),
    load('FoodLog'), load('ActivityLog'), load('WaterLog'), load('WeightLog'),
    load('Task'), load('Habit', { createdAt: 1 }), load('HabitLog'), load('WorkoutTemplate', { name: 1 }),
    Food.find({ userId }).sort({ name: 1 }).lean(),
    load('HealthLog'), load('Fast', { startedAt: 1 }), load('Goal', { createdAt: 1 }),
    load('FoodPreference', {}), load('PlanTemplate', { name: 1 }), load('CoachState', {}),
    load('Medicine', { createdAt: 1 }), load('MedLog'), require('../models/ShareLink').find({ userId }).select('-tokenHash').lean(),
    load('TrainingProgram', {}),
    load('BodyPlanSession'),
    load('LiftEntry'),
    load('Recipe', { createdAt: 1 }), load('SavedMeal', { createdAt: 1 }), load('MealPlan', { createdAt: 1 }),   // were missing from backups before v62
  ]);
  const readiness = await load('Readiness');
  const collections = await load('Collection', { createdAt: 1 });      // were missing from the export before
  const foodReports = await load('FoodReport', { createdAt: 1 });
  const customPlanSet = (await load('CustomPlanSet', {}))[0] || null;   // the person's own workout plans and which one is in use
  const workoutPlan = (await load('WorkoutPlanItem', { date: 1 })).map(({ date, kind, title, minutes, exercises, note, status, movedFrom }) => ({ date, kind, title, minutes, exercises, note, status, movedFrom }));   // planned workouts
  const syncRecords = (await load('SyncRecord', { seq: 1 })).map(({ space, kind, rid, data, changedAt, deleted }) => ({ space, kind, rid, data, updatedAt: changedAt, deleted }));   // Gym log synced from the person's devices
  return { user, collections, foodReports, profile: profile[0] || null, foodLogs, activityLogs, waterLogs, weightLogs, tasks, habits, habitLogs, templates, customFoods, healthLogs, fasts, goals, foodPreferences: foodPrefs[0] || null, planTemplates, coachState: coachState[0] || null, medicines, medLogs, shareLink: shareLinks[0] || null, trainingProgram: trainingPrograms[0] || null, bodyPlanSessions, liftEntries, recipes, savedMeals, mealPlans, readiness, customPlans: customPlanSet, syncRecords, workoutPlan };
}

const CSV_HEADERS = ['type', 'date', 'name', 'quantity', 'unit', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'details', 'notes'];

function toCsvRows(d) {
  const r = (o) => ({ quantity: '', unit: '', calories: '', protein_g: '', carbs_g: '', fat_g: '', details: '', notes: '', ...o });
  const rows = [];
  for (const l of d.foodLogs) {
    const n = l.nutritionTotal || {};
    rows.push(r({
      type: 'food', date: l.date, name: l.foodName, quantity: l.consumedQuantity, unit: l.servingUnit,
      calories: Math.round(n.calories || 0), protein_g: +(n.protein || 0).toFixed(1), carbs_g: +(n.carbohydrates || 0).toFixed(1), fat_g: +(n.fat || 0).toFixed(1),
      details: l.mealType, notes: l.notes,
    }));
  }
  for (const l of d.activityLogs) {
    rows.push(r({ type: 'exercise', date: l.date, name: l.activityName, quantity: l.durationMinutes, unit: 'min', calories: -Math.round(l.caloriesBurned || 0), details: l.category, notes: l.notes }));
  }
  for (const l of d.healthLogs || []) rows.push(r({ type: l.type, date: l.date, name: l.type, quantity: l.value, unit: '', details: l.value2 != null ? `value2 ${l.value2}` : '', notes: l.notes }));
  const medName = new Map((d.medicines || []).map((m) => [String(m._id), m]));
  for (const l of d.medLogs || []) { const m = medName.get(String(l.medId)); rows.push(r({ type: 'medicine', date: l.date, name: m ? m.name : 'Medicine', details: `taken at ${l.time}`, notes: m && m.dose ? m.dose : '' })); }
  for (const l of d.waterLogs) rows.push(r({ type: 'water', date: l.date, name: 'Water', quantity: l.amountMl, unit: 'ml', notes: l.notes }));
  const scaleName = new Map(((d.profile && d.profile.weightScales) || []).map((s) => [s.id, s.name]));
  for (const l of d.weightLogs) rows.push(r({ type: 'weight', date: l.date, name: 'Weight', quantity: l.weightKg, unit: 'kg', details: scaleName.get(l.scaleId || 'main') || '', notes: l.notes })); // details = the scale it was read on
  for (const t of d.tasks) {
    if (t.skipped) continue;
    rows.push(r({ type: 'task', date: t.date, name: t.title, details: `${t.completed ? 'done' : 'open'}${t.time ? ` @ ${t.time}` : ''}; ${t.priority}; ${t.recurrence}`, notes: t.notes }));
  }
  for (const l of d.habitLogs) {
    rows.push(r({ type: 'habit', date: l.date, name: l.habitName, quantity: l.completedValue, unit: l.unit, details: l.completed ? 'done' : `target ${l.target}`, notes: l.notes }));
  }
  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.type.localeCompare(b.type));
}

router.get('/export', exportLimiter, wrap(async (req, res) => {
  const format = v.oneOf(req.query.format, 'format', ['csv', 'json'], 'csv');
  const data = await collectExport(req.user.id);
  const stamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="flexfit-export-${stamp}.json"`);
    return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="flexfit-export-${stamp}.csv"`);
  res.send('\uFEFF' + toCsv(CSV_HEADERS, toCsvRows(data))); // BOM so Excel opens UTF-8 correctly
}));

// ---------------------------------------------------------------- delete account
router.delete('/me', rateLimit({ windowMs: 60 * 60_000, max: 5, keyFn: (req) => `del|${req.user?.id || req.ip}` }), wrap(async (req, res) => {
  const id = req.user.id;
  // Deleting is permanent, so a stolen or unattended session is not enough: the account password is asked for again.
  // (An account made with Google has no password of its own: it uses "Set a password" in the app first, see /set-password below.)
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const owner = await User.findById(id).select('passwordHash passwordIsPlaceholder');
  if (!owner) throw new HttpError(404, 'Account was not found or was already deleted');
  if (owner.passwordIsPlaceholder === true) throw new HttpError(403, 'This account signs in with Google and has no password yet. Choose "Set a password" first, then delete.', 'PASSWORD_NOT_SET');
  if (!password || !(await bcrypt.compare(password, owner.passwordHash))) throw new HttpError(403, 'Please enter your password to delete your account.', 'PASSWORD_REQUIRED');

  // Delete everything this person owns before the user record itself. The shared food/activity
  // catalogues are intentionally kept (reference data), but the person's own custom foods go.
  const deleted = {};
  for (const name of PERSONAL_MODELS) {
    const result = await require(`../models/${name}`).deleteMany({ userId: id });
    deleted[name] = result.deletedCount || 0;
  }
  deleted.CustomFoods = (await Food.deleteMany({ userId: id })).deletedCount || 0;
  await Food.updateMany({ favoriteBy: id }, { $pull: { favoriteBy: id } });

  const userResult = await User.deleteOne({ _id: id });
  if (userResult.deletedCount !== 1) throw new HttpError(404, 'Account was not found or was already deleted');

  // Data from very old single-user versions carried no userId. If this was the last account,
  // those orphans can only be this person's, so remove them too.
  if ((await User.countDocuments()) === 0) {
    for (const name of PERSONAL_MODELS) {
      await require(`../models/${name}`).deleteMany({ $or: [{ userId: { $exists: false } }, { userId: null }] });
    }
  }

  sessionGuard.markGone(id);   // its tokens stop working at once, so nothing can write orphan data after this
  console.log(`Account ${id} deleted permanently`, deleted);
  res.json({ success: true, message: 'Account and all personal data deleted permanently' });
}));

// Printable report for a dietitian / doctor: targets, averages, a day-by-day table and the food diary. GET /api/account/report.pdf?from=&to=&diary=true
router.get('/report.pdf', exportLimiter, wrap(async (req, res) => {
  const uid = req.user.id;
  const to = req.query.to ? v.date(req.query.to, 'to') : todayUtc();
  const from = req.query.from ? v.date(req.query.from, 'from') : addDays(to, -29);
  if (from > to || diffDays(from, to) > 92) throw new HttpError(400, 'Choose a range of up to 93 days');
  const [user, profile, { days }, foodLogs] = await Promise.all([
    User.findById(uid).select('name').lean(),
    Profile.findOne({ userId: uid }).lean(),
    buildHistory(uid, from, to),
    req.query.diary === 'false' ? [] : FoodLog.find({ userId: uid, date: { $gte: from, $lte: to } }).sort({ date: 1, createdAt: 1 }).select('date mealType foodName consumedQuantity servingUnit nutritionTotal').lean(),
  ]);
  const calories = dailyTarget(profile), e = expectedEnergy(profile);
  const targets = { calories, ...resolveTargets(profile).macros };
  targets.carbs = targets.carbs;
  const weighIns = days.filter((d) => d.weighIn);
  const weight = weighIns.length > 1 ? { start: weighIns[0].weightKg, end: weighIns[weighIns.length - 1].weightKg, change: Math.round((weighIns[weighIns.length - 1].weightKg - weighIns[0].weightKg) * 10) / 10 } : null;
  const pdf = await buildPdf(buildReportLines({ user, profile, targets, days, foodLogs, from, to, weight }), { title: `FlexFit report ${from} to ${to}` });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="flexfit-report-${from}_${to}.pdf"`, 'Cache-Control': 'no-store' }).send(pdf);
}));

/** The export as ready-to-attach files (JSON is complete, CSV opens in a spreadsheet). Used by the weekly backup email. */
async function buildExportFiles(userId) {
  const data = await collectExport(userId);
  const stamp = new Date().toISOString().slice(0, 10);
  return [
    { filename: `flexfit-export-${stamp}.json`, contentType: 'application/json', content: Buffer.from(JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2), 'utf8') },
    { filename: `flexfit-export-${stamp}.csv`, contentType: 'text/csv', content: Buffer.from('\uFEFF' + toCsv(CSV_HEADERS, toCsvRows(data)), 'utf8') },
  ];
}

module.exports = router;
module.exports.buildExportFiles = buildExportFiles;
module.exports.toCsvRows = toCsvRows;
