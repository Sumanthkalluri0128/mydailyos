const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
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
const { dailyTarget, expectedEnergy, resolveTargets } = require('../lib/energy');
const { addDays, diffDays, todayUtc } = require('../lib/dates');

const { s, body } = require('../lib/schema');

const router = express.Router();
router.use(requireAuth);

const PERSONAL_MODELS = [
  'Profile', 'WeightLog', 'WaterLog', 'Task', 'Habit', 'HabitLog', 'FoodLog', 'ActivityLog', 'WorkoutTemplate',
  'HealthLog', 'Fast', 'SavedMeal', 'MealPlan', 'Recipe', 'Goal', 'Collection', 'FoodPreference', 'PlanTemplate', 'FoodReport', 'CoachState', 'Medicine', 'MedLog', 'ShareLink', 'TrainingProgram', 'BodyPlanSession', 'LiftEntry', 'CustomPlanSet', 'Readiness', 'SyncRecord', 'SyncCounter', 'WorkoutPlanItem', 'DayMark',
];

const passwordLimiter = rateLimit({
  windowMs: 15 * 60_000, max: 8, keyFn: (req) => `pw|${req.user?.id || req.ip}`,
  message: 'Too many password attempts. Please wait a few minutes.',
});
const exportLimiter = rateLimit({
  windowMs: 60 * 60_000, max: 20, keyFn: (req) => `export|${req.user?.id || req.ip}`,
  message: 'Too many exports. Please try again later.',
});

const freshStartLimiter = rateLimit({
  windowMs: 60 * 60_000, max: 10, keyFn: (req) => `fresh|${req.user?.id || req.ip}`,
  message: 'Too many resets. Please try again later.',
});

// POST /api/account/fresh-start { today, confirm: true }  Resets analysis, predictions, targets, plan, coach and achievements from `today` on.
// No log is changed or deleted. There is no undo, so the client must send confirm:true.
router.post('/fresh-start', freshStartLimiter, body(s.object({ today: s.required(s.date()), confirm: s.boolean() })), wrap(async (req, res) => {
  if (req.body?.confirm !== true) throw new HttpError(400, 'Fresh start cannot be undone: send confirm:true to continue');
  const today = v.date(req.body.today, 'today');
  const out = await require('../lib/freshStart').freshStart(req.user.id, today);
  if (!out) throw new HttpError(404, 'Profile not found');
  const { profile, ...summary } = out;
  res.json({ success: true, message: `Starting fresh from ${summary.analysisFrom}`, ...summary });
}));

router.get('/me', wrap(async (req, res) => {
  const u = await User.findById(req.user.id).select('_id name email createdAt');
  if (!u) throw new HttpError(404, 'Account not found');
  res.json({ success: true, user: u });
}));

router.post('/change-password', passwordLimiter, wrap(async (req, res) => {
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (next.length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
  if (next.length > 128) throw new HttpError(400, 'New password must be at most 128 characters');

  const user = await User.findById(req.user.id);
  if (!user) throw new HttpError(404, 'Account not found');
  if (!(await bcrypt.compare(current, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect');
  if (current === next) throw new HttpError(400, 'Choose a password different from the current one');

  user.passwordHash = await bcrypt.hash(next, 12);
  user.passwordChangedAt = new Date();
  await user.save();
  sessionGuard.forget(user._id);   // every older sign-in stops working now, not after the cache expires
  // A fresh sign-in for THIS device (the phone reads the token; the website's cookie is renewed so this browser stays signed in). Every other device is signed out.
  const token = jwt.sign({ sub: user._id.toString(), email: user.email }, process.env.JWT_SECRET, { expiresIn: '30d' });
  const viaCookie = !(req.headers.authorization || '').startsWith('Bearer ') && session.enabled() && session.parseCookies(req.headers.cookie)[session.SESSION];
  if (viaCookie) session.issue(res, token);
  res.json({ success: true, message: 'Password updated', token });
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
  const dayMarks = await load('DayMark', { date: 1 });   // "Day complete" ticks
  const customPlanSet = (await load('CustomPlanSet', {}))[0] || null;   // the person's own workout plans and which one is in use
  const workoutPlan = (await load('WorkoutPlanItem', { date: 1 })).map(({ date, kind, title, minutes, exercises, note, status, movedFrom, planSource, seriesId, doneAt }) => ({ date, kind, title, minutes, exercises, note, status, movedFrom, planSource, seriesId, doneAt }));   // planned workouts
  const syncRecords = (await load('SyncRecord', { seq: 1 })).map(({ space, kind, rid, data, changedAt, deleted }) => ({ space, kind, rid, data, updatedAt: changedAt, deleted }));   // Gym log synced from the person's devices
  const stickerAlbum = (await load('Collection', {}))[0] || null;
  return { stickerAlbum, user, profile: profile[0] || null, foodLogs, activityLogs, waterLogs, weightLogs, tasks, habits, habitLogs, templates, customFoods, healthLogs, fasts, goals, foodPreferences: foodPrefs[0] || null, planTemplates, coachState: coachState[0] || null, medicines, medLogs, shareLink: shareLinks[0] || null, trainingProgram: trainingPrograms[0] || null, bodyPlanSessions, liftEntries, recipes, savedMeals, mealPlans, readiness, customPlans: customPlanSet, syncRecords, workoutPlan, dayMarks };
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
  require('../lib/sessionGuard').forget(id); // the next request with this sign-in looks again and is refused

  // Data from very old single-user versions carried no userId. If this was the last account,
  // those orphans can only be this person's, so remove them too.
  if ((await User.countDocuments()) === 0) {
    for (const name of PERSONAL_MODELS) {
      await require(`../models/${name}`).deleteMany({ $or: [{ userId: { $exists: false } }, { userId: null }] });
    }
  }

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
  const pdf = buildPdf(buildReportLines({ user, profile, targets, days, foodLogs, from, to, weight }), { title: `FlexFit report ${from} to ${to}` });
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
