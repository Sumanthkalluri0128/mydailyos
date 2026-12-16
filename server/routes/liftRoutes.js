// Lift tracking: every exercise of every finished workout, with each set's weight and what the weight means (per dumbbell, total, body weight + extra, assist).
// The apps send a workout once it is finished (safe to send twice: one row per workout and exercise). The Smart program keeps using /api/body-plan/session
// to adapt; this is the place to LOOK at your lifts over time, whichever plan they came from.
const express = require('express');
const { isValidWeightKg } = require('../lib/weightRange');
const LiftEntry = require('../models/LiftEntry');
const BodyPlanSession = require('../models/BodyPlanSession');
const ActivityLog = require('../models/ActivityLog');
const { buildWorkouts } = require('../lib/workoutHistory');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { summarize, overviewOf, MODES } = require('../lib/liftSummary');
const { mergeLiftSources } = require('../lib/liftSources');
const { addDays, todayUtc } = require('../lib/dates');
const { canonicalLiftId, idsFor } = require('../lib/liftIds');
const { clampRange, windowFor } = require('../lib/analysisWindow');

const router = express.Router();
router.use(requireAuth);

const MAX_EXERCISES = 40, MAX_SETS = 20;
const clamp = (x, lo, hi, dp = 2) => { const n = Number(x); if (!Number.isFinite(n)) return 0; const f = 10 ** dp; return Math.min(hi, Math.max(lo, Math.round(n * f) / f)); };
const cleanRpe = (x) => { const n = Math.round(Number(x)); return n >= 1 && n <= 10 ? n : null; };
const text = (x, max) => String(x == null ? '' : x).trim().slice(0, max);
const safeId = (x) => text(x, 80).replace(/[^\w.:-]/g, '-');

/** One exercise as it is stored: sets trimmed, totals worked out again so a bad client cannot store nonsense. */
function cleanExercise(e, ctx) {
  const raw = safeId(e && e.id);
  if (!raw) return null;
  const id = canonicalLiftId(raw); // the web and the phone name some exercises differently: one lift, one id
  const mode = MODES.includes(e.mode) ? e.mode : 'total';
  const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, MAX_SETS).map((x) => ({
    reps: clamp(x && x.reps, 0, 1000, 0),
    seconds: clamp(x && x.seconds, 0, 7200, 0),
    weightKg: clamp(x && x.weightKg, 0, 1000),
    totalKg: clamp(x && x.totalKg, 0, 3000),
    rpe: cleanRpe(x && x.rpe),
  })).filter((x) => x.reps > 0 || x.seconds > 0);
  if (!sets.length) return null;
  const topKg = mode === 'assist' ? Math.min(...sets.map((s) => s.weightKg)) : Math.max(...sets.map((s) => s.weightKg));
  const volumeKg = Math.round(sets.reduce((n, s) => n + s.totalKg * s.reps, 0));
  return {
    clientId: `${ctx.sessionId}:${id}`.slice(0, 140), sessionId: ctx.sessionId, date: ctx.date, planId: ctx.planId, title: ctx.title,
    exerciseId: id, name: text(e.name, 120), cat: text(e.cat, 30).toLowerCase(),
    muscles: (Array.isArray(e.muscles) ? e.muscles : []).slice(0, 24).map((m) => text(m, 30)).filter(Boolean),
    mode, hands: mode === 'each' ? Math.min(2, Math.max(1, Math.round(Number(e.hands) || 2))) : 0, timed: !!e.timed,
    bodyKg: ctx.bodyKg, sets, topKg, volumeKg,
  };
}

// POST /api/lifts   { sessionId, date, planId?, title?, bodyKg?, exercises: [{ id, name, cat?, muscles?, mode, hands?, timed?, sets: [{ reps, seconds?, weightKg, totalKg, rpe? }] }] }
router.post('/', wrap(async (req, res) => {
  const b = req.body || {};
  const date = v.date(b.date);
  if (date > addDays(todayUtc(), 1)) throw new HttpError(400, 'A workout cannot be in the future');
  const sessionId = text(b.sessionId, 80).replace(/[^\w.:-]/g, '-');
  if (!sessionId) throw new HttpError(400, 'sessionId is required');
  const ctx = { sessionId, date, planId: text(b.planId, 60), title: v.string(b.title, 'title', { max: 80 }), bodyKg: isValidWeightKg(b.bodyKg) ? Number(b.bodyKg) : 0 };
  const rows = (Array.isArray(b.exercises) ? b.exercises : []).slice(0, MAX_EXERCISES).map((e) => cleanExercise(e || {}, ctx)).filter(Boolean);
  if (!rows.length) return res.json({ success: true, saved: 0 });
  await LiftEntry.bulkWrite(rows.map((row) => ({
    updateOne: { filter: { userId: req.user.id, clientId: row.clientId }, update: { $set: { ...row, userId: req.user.id } }, upsert: true },
  })), { ordered: false });
  res.status(201).json({ success: true, saved: rows.length });
}));

// GET /api/lifts/summary?days=180   one line per exercise: last time, best, trend, progress verdict (up / same / down, plateau), a short series for a chart; plus `overview` for the headline
router.get('/summary', wrap(async (req, res) => {
  const days = Math.round(v.number(req.query.days, 'days', { min: 7, max: 730, required: false, def: 180 }));
  const today = req.query.date ? v.date(req.query.date) : todayUtc();
  const userId = req.user.id;
  const range = clampRange(await windowFor(userId), { $gte: addDays(today, -days), $lte: today });   // analysis only: fresh start ignores older lifts here (the lifts list and History still show them)
  // every place a lift can be logged: finished workouts, Smart-program sessions, and exercises added on their own (Gym log / Exercise logger)
  const [lifts, sessions, logs] = await Promise.all([
    LiftEntry.find({ userId, date: range }).select('exerciseId name cat muscles mode hands date sets volumeKg').sort({ date: -1 }).limit(4000).lean(),
    BodyPlanSession.find({ userId, date: range, status: { $ne: 'skipped' } }).select('date status exercises').sort({ date: -1 }).limit(800).lean(),
    ActivityLog.find({ userId, date: range, 'sets.0': { $exists: true } }).select('clientId date activityName category weightKg sets').sort({ date: -1 }).limit(2000).lean(),
  ]);
  // rows saved before the id table existed may still carry the other app's id: merge them here so the history is one line
  const rows = mergeLiftSources({
    lifts: lifts.map((r) => ({ ...r, exerciseId: canonicalLiftId(r.exerciseId) })),
    sessions: sessions.map((s) => ({ ...s, exercises: (s.exercises || []).map((e) => ({ ...e, id: canonicalLiftId(e.id) })) })),
    logs,
  });
  const exercises = summarize(rows, { today });
  res.json({ success: true, days, exercises, overview: overviewOf(exercises) });
}));

// GET /api/lifts/workouts?days=400&date=YYYY-MM-DD   the finished workouts as History shows them (any device, any plan), newest first.
// Rebuilt from the lifts, the Smart-program sessions and the calorie entries, so History is never emptier than "My lifts".
router.get('/workouts', wrap(async (req, res) => {
  const days = Math.round(v.number(req.query.days, 'days', { min: 7, max: 1095, required: false, def: 400 }));
  const today = req.query.date ? v.date(req.query.date) : todayUtc();
  const range = { $gte: addDays(today, -days), $lte: addDays(today, 1) };
  const userId = req.user.id;
  const [lifts, sessions, logs] = await Promise.all([
    LiftEntry.find({ userId, date: range }).select('sessionId date title exerciseId name cat muscles mode hands timed sets').sort({ date: -1 }).limit(4000).lean(),
    BodyPlanSession.find({ userId, date: range, status: { $ne: 'skipped' } }).select('clientId date title minutes feel notes exercises').sort({ date: -1 }).limit(600).lean(),
    ActivityLog.find({ userId, date: range, clientId: { $regex: '^(bp-wp-|wp-|ws-)' } }).select('clientId date activityName durationMinutes caloriesBurned notes').sort({ date: -1 }).limit(1000).lean(),
  ]);
  const rows = lifts.map((r) => ({ ...r, exerciseId: canonicalLiftId(r.exerciseId) }));
  res.json({ success: true, workouts: buildWorkouts({ lifts: rows, sessions: sessions.map((s) => ({ ...s, exercises: (s.exercises || []).map((e) => ({ ...e, id: canonicalLiftId(e.id) })) })), logs }) });
}));

// GET /api/lifts?exercise=<id>&days=365   every stored entry of ONE exercise, newest first (the table under a chart)
router.get('/', wrap(async (req, res) => {
  const exercise = safeId(req.query.exercise);
  if (!exercise) throw new HttpError(400, 'exercise is required');
  const days = Math.round(v.number(req.query.days, 'days', { min: 7, max: 1095, required: false, def: 365 }));
  const today = req.query.date ? v.date(req.query.date) : todayUtc();
  const rows = await LiftEntry.find({ userId: req.user.id, exerciseId: { $in: idsFor(exercise) }, date: { $gte: addDays(today, -days), $lte: today } }).sort({ date: -1, createdAt: -1 }).limit(200).lean();
  res.json({ success: true, entries: rows });
}));

// DELETE /api/lifts/session/:sessionId   the workout was deleted in the app: its lifts go too (safe to repeat)
router.delete('/session/:sessionId', wrap(async (req, res) => {
  const sessionId = text(req.params.sessionId, 80).replace(/[^\w.:-]/g, '-');
  if (!sessionId) throw new HttpError(400, 'sessionId is required');
  const r = await LiftEntry.deleteMany({ userId: req.user.id, sessionId });
  res.json({ success: true, deleted: r.deletedCount || 0 });
}));

module.exports = router;
