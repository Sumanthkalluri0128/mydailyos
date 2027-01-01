// Body plan: GET builds the plan for the body goal the person picked (or previews another one); POST /apply saves that goal so every
// calorie / macro / quest number in the app follows it. Both take the person's training setup (place, level, days, minutes, equipment,
// limits, focus): GET previews it without saving, POST /apply saves it with the body goal.
const { trackDietStart } = require('../lib/dietStart');
const { withGoalEffects, withTargetDirection } = require('../lib/weightGoal');
const express = require('express');
const CoachState = require('../models/CoachState');
const { markForecastStale } = require('../lib/coachDirty');
const { markCoachDirty } = require('../lib/coachDirty');
const Profile = require('../models/Profile');
const HealthLog = require('../models/HealthLog');
const { weightPoints } = require('../lib/weightData');
const ActivityLog = require('../models/ActivityLog');
const Activity = require('../models/Activity');
const BodyPlanSession = require('../models/BodyPlanSession');
const Readiness = require('../models/Readiness');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { bodyPlan, TYPES, TYPE_IDS } = require('../lib/bodyPlan');
const { sanitizePrefs, TRAINING_OPTIONS, maxDaysFor } = require('../lib/trainingPlan');
const { adapt, applyAdapt, sessionHighlights } = require('../lib/bodyPlanAdapt');
const { addDays, todayUtc } = require('../lib/dates');
const { refreshAutoActivity } = require('../lib/dailyCoachData');
const { refreshStoredTarget } = require('../lib/profileEnergy');
const { resolveStart } = require('../lib/planStart');
const { smartSessionKcal } = require('../lib/smartSessionKcal');
const { reconcileHealthConnect } = require('../lib/hcReconcile');
const { clampFrom, clampFilter, windowFor } = require('../lib/analysisWindow');

const router = express.Router();
router.use(requireAuth);

const { TAPE_IDS, BODY_TYPES, RANGES } = require('../lib/bodyTape');
const { ageNow, ageFromDob } = require('../lib/energy');
const { SITES } = require('../lib/targetMeasures');
const { WEIGHT_MIN_KG, WEIGHT_MAX_KG } = require('../lib/weightRange');

// Latest reading of each tape measurement (cm), with its date, plus the logged body fat (%). One query for the whole body store.
async function latestBody(userId) {
  const rows = await HealthLog.find({ userId, type: { $in: BODY_TYPES } }).sort({ date: -1, createdAt: -1 }).limit(400).lean();
  const latest = {};
  for (const r of rows) if (latest[r.type] === undefined) latest[r.type] = { value: r.value, date: r.date };
  const measures = {};
  for (const t of TAPE_IDS) if (latest[t]) measures[t] = latest[t].value;
  return { measures, latest };
}

const typeList = () => TYPE_IDS.map((id) => ({ id, label: TYPES[id].label, blurb: TYPES[id].blurb }));

// Saved setup, with any preview values from the query on top (a query key that is present replaces the saved one, even when empty).
const PREF_KEYS = ['place', 'level', 'days', 'minutes', 'equipment', 'limits', 'focus', 'weekdays'];
function prefsFor(profile, override) {
  const saved = profile?.training ? { ...profile.training } : {};
  if (override) for (const k of PREF_KEYS) if (override[k] !== undefined) saved[k] = override[k];
  return sanitizePrefs(saved);
}

// What the person actually did, for the adaptive plan: 26 weeks of Body plan sessions, other workouts, weigh-ins and waist readings.
async function history(userId, today) {
  // Fresh start: phase and week counting begin on the reset day, so no earlier session, workout, weigh-in or waist reading is read.
  const win = await windowFor(userId);
  const from = clampFrom(win, addDays(today, -182)), fromW = clampFrom(win, addDays(today, -70));
  const [sessions, activity, weights, waists, readiness] = await Promise.all([
    BodyPlanSession.find({ userId, date: { $gte: from, $lte: today } }).sort({ date: 1, createdAt: 1 }).limit(500).lean(),
    ActivityLog.find({ userId, date: { $gte: from, $lte: today } }).select('date category activityName durationMinutes sets clientId').limit(1500).lean(),
    weightPoints(userId, { date: { $gte: fromW, $lte: today } }),
    HealthLog.find({ userId, type: 'waist', date: { $gte: fromW, $lte: today } }).select('date value').sort({ date: 1 }).limit(60).lean(),
    Readiness.find({ userId, date: { $gte: clampFrom(win, addDays(today, -14)), $lte: today } }).select('date sleepHours energy soreness stress').sort({ date: 1 }).lean(),
  ]);
  return { sessions, activity, weights, waists, readiness };
}

async function build(userId, wanted, override, date, fresh = false) {
  const today = date || todayUtc();
  // Same profile Home reads: GET /api/profile first refreshes the automatic activity level, which changes TDEE and so calories and macros.
  // Reading the raw profile here made this page (and the phone's Body plan tab) disagree with the Home macros card.
  let profile = null;
  try { const fresh = await refreshAutoActivity(userId, today); profile = fresh ? (typeof fresh.toObject === 'function' ? fresh.toObject() : fresh) : null; } catch (_) { /* fall back to the stored profile */ }
  const [stored, { measures, latest }, hist] = await Promise.all([profile ? null : Profile.findOne({ userId }).lean(), latestBody(userId), history(userId, today)]);
  profile = profile || stored;
  const chosen = profile?.goals?.bodyType || '';
  const type = wanted || chosen;
  const prefs = prefsFor(profile, override);
  const plan = bodyPlan({ profile: profile || {}, type, measures, latest, prefs, fresh });
  if (plan.ready) {
    // Adapt to what was really done. Never throws into the plan: if anything is odd, the person still gets the base program.
    try {
      const a = adapt({
        program: plan.training.program, prefs: plan.training.prefs, mode: plan.mode, today,
        startedOn: clampFrom(profile, profile?.goals?.bodyPlanStartedOn || '') || '', paceKgPerWeek: plan.goal.weeklyPaceKg,
        maxDays: maxDaysFor(plan.training.prefs.level, ageNow(profile)), ...hist,
      });
      if (a) { plan.training.program = applyAdapt(plan.training.program, a); plan.adapt = a; }
    } catch (e) { plan.adaptError = 'Your plan could not be adjusted just now, so the starting program is shown.'; }
  }
  // A custom protein number pins Home and the phone to that value while this page shows the automatic one. Say so, instead of silently disagreeing.
  try {
    const pin = Number(profile?.goals?.proteinTarget);
    if (plan.ready && plan.macros && pin > 0 && Math.abs(pin - plan.macros.protein) > 1) {
      plan.notes = plan.notes || [];
      plan.notes.unshift(`You set your own protein number (${Math.round(pin)} g), so Home shows that. This plan suggests ${plan.macros.protein} g. Saving this plan switches protein back to automatic so every screen agrees.`);
      plan.proteinOverride = Math.round(pin);
    }
  } catch (_) { /* notes are optional */ }
  return { profile: profile || {}, measures, chosen, plan, hist };
}

/** The `plan.*` fields behind the progress cards, derived from the saved body plan. Losing: keep the old start or begin fresh. Anything else: no weight target, so no progress bar. */
function progressRecordFor({ profile, plan, today, startMode }) {
  const old = profile?.plan || {};
  if (plan.mode !== 'lose' || !(plan.goal?.targetWeightKg > 0)) return old.active ? { 'plan.active': false } : {};
  const cur = Number(profile?.currentWeightKg);
  if (!(cur > 0)) return {};
  const start = resolveStart({ plan: old, requested: startMode, currentKg: cur, today });
  const weeks = Number(plan.goal.weeks) > 0 ? Number(plan.goal.weeks) : 0;
  const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + weeks * 7);
  return {
    'plan.active': true, 'plan.startKg': start.startKg, 'plan.startDate': start.startDate,
    'plan.byDate': weeks ? d.toISOString().slice(0, 10) : (old.byDate || ''),
  };
}

router.get('/', wrap(async (req, res) => {
  const wanted = req.query.type ? v.oneOf(req.query.type, 'type', TYPE_IDS) : '';
  const override = {};
  for (const k of PREF_KEYS) if (req.query[k] !== undefined) override[k] = req.query[k];
  const date = req.query.date ? v.date(req.query.date) : undefined;
  const { measures, chosen, plan } = await build(req.user.id, wanted, override, date);
  res.json({ success: true, types: typeList(), chosen, measures, plan, trainingOptions: TRAINING_OPTIONS });
}));

async function applyPlan(req, res) {
  const type = v.oneOf(req.body?.type, 'type', TYPE_IDS);
  const sentTraining = req.body?.training && typeof req.body.training === 'object' ? sanitizePrefs(req.body.training) : null;
  const date = req.body?.date ? v.date(req.body.date) : undefined;
  const { profile, measures, plan } = await build(req.user.id, type, sentTraining || undefined, date, req.body?.recalc === true); // the Save button recalculates fresh; small training edits keep the live numbers
  if (!plan.ready) return res.status(400).json({ success: false, message: plan.message, plan });
  const trainingSet = sentTraining ? { training: sentTraining } : {};
  if (!profile?.goals?.bodyPlanStartedOn) trainingSet['goals.bodyPlanStartedOn'] = date || todayUtc(); // week counting starts the day the plan is first saved
  if (plan.safety.some((s) => s.id === 'underweight')) {
    // Underweight: save the body goal for macros but never set a weight-loss target (a gain target the person typed is kept).
    await Profile.updateOne({ userId: req.user.id }, { $set: { 'goals.bodyType': type, 'goals.targetWeightKg': plan.mode === 'build' && plan.goal.custom ? plan.goal.targetWeightKg : null, 'goals.proteinTarget': null, 'goals.calorieMode': 'auto', 'goals.buildMode': plan.mode === 'build' && !plan.goal.custom, ...(plan.mode === 'build' ? { 'goals.weeklyPaceKg': plan.goal.buildPaceKg } : {}), ...(profile?.plan?.active ? { 'plan.active': false } : {}), ...trainingSet } });
    await markForecastStale(CoachState, req.user.id);
    try { const saved = await Profile.findOne({ userId: req.user.id }); await refreshStoredTarget(Profile, saved); } catch (_) { /* the plan is saved either way */ }
    return res.json({ success: true, applied: { bodyType: type, targetWeightKg: null, training: !!sentTraining }, measures, plan });
  }
  const set = {
    'goals.bodyType': type,
    'goals.calorieMode': 'auto',
    'goals.proteinTarget': null, // automatic: follows weight and body goal
    'goals.targetWeightKg': plan.mode === 'lose' || (plan.mode === 'build' && plan.goal.custom) ? plan.goal.targetWeightKg : null,
    'goals.stepsTarget': plan.steps,
    ...trainingSet,
  };
  if (plan.mode === 'lose') set['goals.weeklyPaceKg'] = plan.goal.weeklyPaceKg;
  set['goals.buildMode'] = plan.mode === 'build' && !plan.goal.custom;
  if (plan.mode === 'build') set['goals.weeklyPaceKg'] = plan.goal.buildPaceKg;
  // Choosing a body goal also starts (or ends) the weight-progress record, so the Home and Progress cards follow it everywhere.
  Object.assign(set, progressRecordFor({ profile, plan, today: date || todayUtc(), startMode: req.body?.startMode }));
  withGoalEffects(set);
  // Keep the direction the person set; only a different number is judged again.
  if (set['goals.targetWeightKg'] > 0 && Number(set['goals.targetWeightKg']) !== Number(profile?.goals?.customTargetWeightKg)) withTargetDirection(set, profile?.currentWeightKg);
  await Profile.updateOne({ userId: req.user.id }, { $set: set });
  await trackDietStart(req.user.id, profile, date || todayUtc());
  await markForecastStale(CoachState, req.user.id);
  try { const saved = await Profile.findOne({ userId: req.user.id }); await refreshStoredTarget(Profile, saved); } catch (_) { /* the plan is saved either way */ }
  res.json({ success: true, applied: { bodyType: type, targetWeightKg: set['goals.targetWeightKg'], weeklyPaceKg: set['goals.weeklyPaceKg'] ?? null, stepsTarget: plan.steps, training: !!sentTraining }, measures, plan });
}
router.post('/apply', wrap(applyPlan));

/** { type: cm | null } for the sites that have a target; null removes the person's own number. */
function cleanMeasures(raw) {
  const out = {};
  for (const [type, value] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!SITES.includes(type)) throw new HttpError(400, `Unknown measurement: ${type}`);
    if (value === null || value === '') { out[type] = null; continue; }
    const [lo, hi] = RANGES[type];
    out[type] = v.number(value, type, { min: lo, max: hi });
  }
  return out;
}
const cleanTarget = (x) => v.nullableNumber(x, 'targetWeightKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG });

// Sign-up screen: the same plan the Body plan will show, worked out from what is typed so far. Nothing is saved.
router.post('/preview', wrap(async (req, res) => {
  const b = req.body || {};
  const type = v.oneOf(b.type, 'type', TYPE_IDS);
  const dateOfBirth = v.date(b.dateOfBirth, 'dateOfBirth');
  const measures = Object.fromEntries(Object.entries(cleanMeasures(b.measures)).filter(([, x]) => x !== null));
  const profile = {
    dateOfBirth, age: ageFromDob(dateOfBirth),
    sex: v.oneOf(b.sex, 'sex', ['male', 'female', 'other']),
    heightCm: v.number(b.heightCm, 'heightCm', { min: 50, max: 250 }),
    currentWeightKg: v.number(b.weightKg, 'weightKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG }),
    activityLevel: v.oneOf(b.activityLevel, 'activityLevel', ['sedentary', 'light', 'moderate', 'very_active', 'extra_active']),
    healthFlags: Array.isArray(b.healthFlags) ? b.healthFlags.map(String).slice(0, 20) : [],
    goals: { bodyType: type, phase: v.oneOf(b.phase, 'phase', ['', 'lean', 'bulk'], ''), customTargetWeightKg: cleanTarget(b.targetWeightKg) },
  };
  res.json({ success: true, plan: bodyPlan({ profile, type, measures }) });
}));

// The person's own targets: lean or bulk, goal weight and tape targets. An empty value goes back to the plan's estimate.
router.post('/targets', wrap(async (req, res) => {
  const b = req.body || {};
  const date = b.date ? v.date(b.date) : undefined;
  const current = await Profile.findOne({ userId: req.user.id }).lean();
  const set = {};
  if (b.phase !== undefined) set['goals.phase'] = v.oneOf(b.phase, 'phase', ['', 'lean', 'bulk'], '');
  if (b.targetWeightKg !== undefined) {
    const kg = cleanTarget(b.targetWeightKg);
    const w = Number(current?.currentWeightKg), phase = set['goals.phase'] ?? current?.goals?.phase ?? '';
    if (kg && w > 0 && phase === 'lean' && kg > w) throw new HttpError(400, 'That is above your weight now. Choose bulk, or a lower target.');
    if (kg && w > 0 && phase === 'bulk' && kg < w) throw new HttpError(400, 'That is below your weight now. Choose lean, or a higher target.');
    set['goals.customTargetWeightKg'] = kg;
    set['goals.targetDirection'] = kg && w > 0 ? (kg < w - 0.4 ? 'lose' : kg > w + 0.4 ? 'gain' : '') : '';
    if (kg === null) set['goals.targetWeightKg'] = null;
  }
  if (b.measures !== undefined) {
    const merged = { ...(current?.goals?.targetMeasures || {}), ...cleanMeasures(b.measures) };
    for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
    set['goals.targetMeasures'] = Object.keys(merged).length ? merged : null;
  }
  await Profile.updateOne({ userId: req.user.id }, { $set: set }, { upsert: true });
  await markForecastStale(CoachState, req.user.id);
  // With a body goal saved, the calories, pace and goal weight follow the new targets straight away.
  const type = current?.goals?.bodyType;
  if (type && (b.phase !== undefined || b.targetWeightKg !== undefined)) {
    const probe = await build(req.user.id, type, undefined, date, true);
    if (probe.plan.ready) { req.body = { type, date, recalc: true }; return applyPlan(req, res); }
  }
  const { chosen, plan } = await build(req.user.id, '', undefined, date);
  res.json({ success: true, chosen, plan });
}));

// Training setup on its own (used by the Goals screen rollout): saves where / level / days / time / equipment / limits / focus and
// nothing else, so changing how you train never rewrites a goal or a daily target.
router.post('/training', wrap(async (req, res) => {
  if (!req.body?.training || typeof req.body.training !== 'object') throw new HttpError(400, 'training is required');
  const date = req.body?.date ? v.date(req.body.date) : undefined;
  await Profile.updateOne({ userId: req.user.id }, { $set: { training: sanitizePrefs(req.body.training) } }, { upsert: true });
  await markForecastStale(CoachState, req.user.id);
  const { chosen, plan } = await build(req.user.id, '', undefined, date);
  res.json({ success: true, chosen, plan });
}));

// ---------------------------------------------------------------- sessions: what the person did (the plan adapts to these)
const FEEL = ['', 'easy', 'good', 'hard'];
const REASONS = ['', 'tired', 'busy', 'sick', 'pain', 'travel', 'rest'];
const PAIN = ['knee', 'back', 'shoulder', 'wrist', 'elbow', 'other', 'dizzy'];
const WAYS = ['gym', 'home', 'quick'];
const PHASES = ['', 'learn', 'build', 'easy', 'back'];

/** Clean what the phone or browser sent. Unknown values are dropped; numbers are clamped; nothing here can write outside the schema. */
/** Effort of a set, RPE 1-10 in half steps; anything else is simply not recorded. */
function cleanRpe(v) {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n * 2) / 2 : null;
}

function cleanExercises(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 24).map((e) => {
    const id = String(e?.id || '').slice(0, 60);
    if (!/^[\w.-]+$/.test(id)) return null;
    const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, 12).map((x) => ({
      reps: Math.min(1000, Math.max(0, Math.round(Number(x?.reps) || 0))),
      weightKg: Math.min(1000, Math.max(0, Math.round((Number(x?.weightKg) || 0) * 100) / 100)),
      seconds: Math.min(7200, Math.max(0, Math.round(Number(x?.seconds) || 0))),
      rpe: cleanRpe(x?.rpe),
      mode: ['each', 'total', 'bw', 'assist', 'none'].includes(x?.mode) ? x.mode : '',
      totalKg: Math.min(3000, Math.max(0, Math.round((Number(x?.totalKg) || 0) * 100) / 100)),
    })).filter((x) => x.reps > 0 || x.seconds > 0);
    return { id, name: String(e.name || '').slice(0, 120), slot: String(e.slot || '').slice(0, 20), done: e.done !== false && sets.length > 0, sets };
  }).filter(Boolean);
}

router.post('/session', wrap(async (req, res) => {
  const b = req.body || {};
  const date = v.date(b.date);
  const asOf = b.today ? v.date(b.today, 'today') : date >= todayUtc() ? date : undefined; // the person's own "today", for working out the new plan
  if (date > addDays(todayUtc(), 1)) throw new HttpError(400, 'A session cannot be in the future');
  const clientId = v.clientId(b.clientId);
  if (clientId) {
    const existing = await BodyPlanSession.findOne({ userId: req.user.id, clientId }).lean();
    if (existing) { const built = await build(req.user.id, '', undefined, asOf); return res.json({ success: true, duplicate: true, session: existing, highlights: [], plan: built.plan }); }
  }
  const status = v.oneOf(b.status, 'status', ['done', 'partial', 'skipped']);
  const exercises = status === 'skipped' ? [] : cleanExercises(b.exercises);
  if (status !== 'skipped' && !exercises.some((e) => e.done)) throw new HttpError(400, 'Add at least one set, or choose Skip today');
  const pain = [...new Set((Array.isArray(b.pain) ? b.pain : []).map(String).filter((x) => PAIN.includes(x)))];
  const doc = {
    userId: req.user.id, clientId, date, sessionId: String(b.sessionId || '').slice(0, 4), title: v.string(b.title, 'title', { max: 80 }),
    way: v.oneOf(b.way, 'way', WAYS, 'gym'), status,
    reason: status === 'skipped' ? v.oneOf(b.reason, 'reason', REASONS, '') : '',
    feel: status === 'skipped' ? '' : v.oneOf(b.feel, 'feel', FEEL, ''),
    pain: status === 'skipped' ? (b.reason === 'pain' ? ['other'] : []) : pain,
    phase: v.oneOf(b.phase, 'phase', PHASES, ''),
    minutes: Math.min(600, Math.max(0, Math.round(Number(b.minutes) || 0))),
    exercises, notes: v.string(b.notes, 'notes', { max: 300 }),
  };
  // Earlier sessions first (for "heaviest yet"), then save.
  const prior = await BodyPlanSession.find({ userId: req.user.id, date: { $lte: date } }).sort({ date: -1 }).limit(120).lean();
  const saved = await BodyPlanSession.create(doc);
  const highlights = status === 'skipped' ? [] : sessionHighlights(prior, { ...doc, exercises });

  // Count it in the day's exercise totals too (best effort: the session is already saved if this fails).
  if (status !== 'skipped') {
    try {
      const act = await Activity.findOne({ name: 'Strength Training' }).lean();
      const prof = await Profile.findOne({ userId: req.user.id }).select('currentWeightKg').lean();
      const kg = Number(prof?.currentWeightKg) || 0;                   // no silent 70 kg: without a weight the app's own number is used, or no entry is made
      const setsDone = exercises.reduce((t, e) => t + e.sets.length, 0);
      const minutes = Math.max(1, doc.minutes || Math.round(setsDone * 1.5));
      const kcal = smartSessionKcal({ exercises, kg, minutes, sent: b.kcal });   // the shared calorie model; see lib/smartSessionKcal.js
      if (act && kcal != null) await ActivityLog.create({ userId: req.user.id, clientId: clientId ? `bp-${clientId}` : undefined, activityId: act._id, date, activityName: act.name, category: act.category, durationMinutes: minutes, weightKg: kg, met: act.met, caloriesBurned: kcal, caloriesSource: 'manual', notes: `Body plan: ${doc.title || 'workout'}` });
      if (act) await reconcileHealthConnect(req.user.id, [date]);
    } catch (e) { /* the session itself is saved; only the calorie entry is skipped */ }
  }
  await markCoachDirty(CoachState, req.user.id);                      // effort (RPE) taps and new sessions can flip the strength trend
  const built = await build(req.user.id, '', undefined, asOf);
  res.status(201).json({ success: true, session: saved, highlights, plan: built.plan });
}));

router.get('/sessions', wrap(async (req, res) => {
  const days = Math.round(v.number(req.query.days, 'days', { min: 1, max: 182, required: false, def: 56 }));
  const today = req.query.date ? v.date(req.query.date) : todayUtc();
  const rows = await BodyPlanSession.find({ userId: req.user.id, date: { $gte: addDays(today, -days), $lte: today } }).sort({ date: -1, createdAt: -1 }).limit(120).lean();
  res.json({ success: true, sessions: rows });
}));

// Remove a finished smart-plan session by the id the app gave it (its calorie entry goes with it). Safe to repeat: a second call finds nothing and still answers 200,
// which is what lets an app retry a delete that was cut off. The plan is rebuilt without the session, so the effort / strength history it learns from is right again.
router.delete('/session', wrap(async (req, res) => {
  const clientId = v.clientId(req.query.clientId);
  if (!clientId) throw new HttpError(400, 'clientId is required');
  const asOf = req.query.date ? v.date(req.query.date) : undefined;
  const row = await BodyPlanSession.findOneAndDelete({ userId: req.user.id, clientId }).lean();
  await ActivityLog.deleteMany({ userId: req.user.id, clientId: { $in: [clientId, `bp-${clientId}`] } });
  if (row) await markCoachDirty(CoachState, req.user.id);          // a removed session can flip the strength trend, like a new one can
  const built = await build(req.user.id, '', undefined, asOf);
  res.json({ success: true, deleted: row ? 1 : 0, plan: built.plan });
}));

router.delete('/session/:id', wrap(async (req, res) => {
  const id = v.objectId(req.params.id);
  const row = await BodyPlanSession.findOneAndDelete({ _id: id, userId: req.user.id }).lean();
  if (!row) throw new HttpError(404, 'Session not found');
  if (row.clientId) await ActivityLog.deleteMany({ userId: req.user.id, clientId: `bp-${row.clientId}` });
  const built = await build(req.user.id, '', undefined, req.query.date ? v.date(req.query.date) : undefined);
  res.json({ success: true, plan: built.plan });
}));

module.exports = router;
module.exports.build = build;   // lib/planSync needs the same Smart program the app is shown
module.exports.build = build;     // the coach hub reads today's adapted plan through the same function
