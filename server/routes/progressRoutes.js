const express = require('express');
const { microForDay, microForWeeks } = require('../lib/microData');
const Profile = require('../models/Profile');
const Habit = require('../models/Habit');
const { weightEntries } = require('../lib/weightData');
const { loadProfileView } = require('../lib/profileLoad');
const { stepsUpdatedAt } = require('../lib/steps');
const FoodLog = require('../models/FoodLog');
const { computeStreaks } = require('../lib/streaks');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const { buildHistory, getDayDetails, lifetimeTotals } = require('../lib/progress');
const { eventExtraMap } = require('../lib/eventExtra');
const { buildAchievements } = require('../lib/achievements');
const { buildWeeklySummary } = require('../lib/weekly');
const { dailyTarget, expectedEnergy, resolveTargets } = require('../lib/energy');
const { buildCoach } = require('../lib/weeklyCoach');
const { tdeeOptions } = require('../lib/dietStart');
const CoachState = require('../models/CoachState');
const coachG = require('../lib/coachG');
const coachH = require('../lib/coachH');
const toneLines = require('../lib/toneLines');
const { addDays, diffDays, todayUtc } = require('../lib/dates');
const { materializeRecurring } = require('../lib/taskSeries');
// Heavy / rarely used: loaded on first use, not at boot (keeps the first request off the module-load cost).
const weeklyDigest = () => require('../lib/weeklyDigest');
const sendMail = (...a) => require('../lib/mailer').sendMail(...a);
const { rateLimit } = require('../middleware/rateLimit');
const v = require('../lib/validate');

const { cacheGet } = require('../lib/userCache');
const { clampFrom, foodDatesFor } = require('../lib/analysisWindow');

const router = express.Router();
router.use(requireAuth);

const MAX_RANGE_DAYS = 800;

router.get('/history', cacheGet(), wrap(async (req, res) => {
  const from = v.date(req.query.from, 'from');
  const to = v.date(req.query.to, 'to');
  if (from > to) throw new HttpError(400, 'from must not be after to');
  if (diffDays(from, to) > MAX_RANGE_DAYS) throw new HttpError(400, `Range is limited to ${MAX_RANGE_DAYS} days`);
  const history = await buildHistory(req.user.id, from, to);
  // Festival / trip / diet-break room per day, so the phone judges each day against the SAME widened budget the server uses.
  const prof = await Profile.findOne({ userId: req.user.id }).lean();
  const room = await eventExtraMap(req.user.id, (history.days || []).map((d) => d.date), prof);
  const days = (history.days || []).map((d) => (room[d.date] ? { ...d, eventExtra: room[d.date] } : d));
  res.json({ success: true, ...history, days, generatedAt: new Date().toISOString() });
}));

/**
 * Single-day snapshot: every log for the date + a summary.
 * `include` lets a dashboard replace its whole fan-out of requests with this one call:
 *    ?include=profile,habits,weights,tasks,steps
 *      profile -> { profile }     (EXACTLY what GET /api/profile returns: auto activity, measured maintenance, `targets` / `progress` views; ?today= is honoured)
 *      habits  -> { habitDefs }   (the person's habit definitions; `habits` stays the day's habit *logs*)
 *      weights -> { weightLogs }  (weigh-ins, newest first, up to the same 1500 GET /api/weight sends)
 *      tasks   -> tasks in the order GET /api/tasks gives (open first, timed first, priority) instead of the plain history order
 *      steps   -> summary.stepsUpdatedAt (when the saved step count was last written)
 */
const DAY_CACHE_MS = 60_000;   // short: every write by this person bumps their version (lib/userCache), so this is only a backstop
const dayHandler = (dateOf) => wrap(async (req, res) => {
  const date = v.date(dateOf(req), 'date');
  const include = new Set(String(req.query.include || '').split(',').map((s) => s.trim()).filter(Boolean));
  const uid = req.user.id;
  // Stage 1 (parallel): generate today's/future recurring tasks (only for dates that can need it) and load the profile ONCE.
  // The day's task read must come after materializing, so it waits for stage 1; everything else is independent.
  const [, profile] = await Promise.all([
    materializeRecurring(uid, date),
    include.has('profile') ? loadProfileView(uid, req.query.today) : Profile.findOne({ userId: uid }).lean(),
  ]);
  // Stage 2 (parallel): the day itself (reusing the loaded profile's weight), the optional extras, and the event/diet-break extra.
  const [details, habitDefs, weightLogs, stepsAt, extraMap] = await Promise.all([
    getDayDetails(uid, date, { profile }),
    include.has('habits') ? Habit.find({ userId: uid, isActive: true }).sort({ createdAt: 1 }).lean() : null,
    include.has('weights') ? weightEntries(uid, {}, { limit: 1500 }) : null,
    include.has('steps') ? stepsUpdatedAt(uid, date) : null,
    eventExtraMap(uid, [date], profile),
  ]);
  const eventExtra = (extraMap || {})[date] || 0;
  if (include.has('tasks')) details.tasks = require('./taskRoutes').sortTasks(details.tasks);
  if (include.has('steps')) details.summary = { ...details.summary, stepsUpdatedAt: stepsAt };
  res.json({ success: true, ...details, eventExtra, ...(include.has('profile') ? { profile } : {}), ...(habitDefs ? { habitDefs } : {}), ...(weightLogs ? { weightLogs } : {}) });
});
router.get('/day', cacheGet({ ttl: DAY_CACHE_MS }), dayHandler((req) => req.query.date));
router.get('/history/day', cacheGet({ ttl: DAY_CACHE_MS }), dayHandler((req) => req.query.date));
router.get('/day/:date', cacheGet({ ttl: DAY_CACHE_MS }), dayHandler((req) => req.params.date));

router.get('/streaks', cacheGet(), wrap(async (req, res) => {
  const today = v.date(req.query.today);
  const dates = await foodDatesFor(req.user.id);   // fresh start: only days on or after the reset day
  // Rough-day mode: a day with at least one tiny action still counts toward the streak.
  try { dates.push(...(await require('./coachRoutes').roughKeptFor(req.user.id))); } catch { /* optional */ }
  res.json({ success: true, streaks: computeStreaks(dates, today, { freeze: true }) });
}));

// Weekly coach: 1–2 things to change, this week's boss-fight challenge, and a review for the weekly screen.
router.get('/coach', cacheGet(), wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  const uid = req.user.id;
  const profile = await Profile.findOne({ userId: uid }).lean();
  const [history, rows] = await Promise.all([
    buildHistory(uid, clampFrom(profile, addDays(today, -34)), today),
    FoodLog.find({ userId: uid, date: { $gt: addDays(today, -7), $lte: today } }).select('date mealType foodName nutritionTotal').lean(),
  ]);
  const target = dailyTarget(profile);
  const e = expectedEnergy(profile);
  const macros = resolveTargets(profile).macros;
  const goals = profile?.goals || {};
  const targets = {
    calories: target || null, protein: macros?.protein || null,
    waterMl: resolveTargets(profile).waterMl,
    exerciseMinutes: resolveTargets(profile).exerciseMinutes, steps: resolveTargets(profile).steps,
  };
  const meals = rows.map((l) => ({ date: l.date, mealType: l.mealType, calories: Number(l.nutritionTotal?.calories || 0) }));
  const foods = rows.map((l) => ({ name: l.foodName, calories: Number(l.nutritionTotal?.calories || 0) }));
  // "Low on iron 3 weeks in a row" with foods from the person's own log first (only when there is enough vitamin / mineral data).
  let microInsights = [];
  try { microInsights = (await microForWeeks(uid, today)).insights.slice(0, 2); } catch { /* optional */ }
  const cs = await CoachState.findOne({ userId: uid }).lean();
  const coach = buildCoach({ days: history.days, meals, foods, targets, today, expectedTdee: e?.formulaTdee || e?.tdee || null, targetKcal: e?.calorieTarget || null, learn: cs?.learn || {}, maintenanceOptions: e ? tdeeOptions(profile, e, today) : null });
  const tv = coachG.treatView({ treat: cs?.treat, today });
  // Festival / trip window and diet break widen the week; the per-day figure never drops below the calorie floor. Tone changes the review wording.
  const tdee = e?.tdee || null; const monday = coachG.mondayOf(today);
  const extra = coachH.weeklyExtra({ event: cs?.event, dietBreak: cs?.dietBreak, weekStart: monday, target, tdee, profile });
  const wb = coachH.applyWeekExtra(coachG.applyTreat(coach.weekBudget, tv), extra, profile);
  const [rh, rt] = toneLines.reviewLine(cs?.tone, coach.review.mood);
  const review = { ...coach.review, headline: rh, text: rt };
  res.json({ success: true, ...coach, review, weekBudget: wb, treat: tv, microInsights, tone: toneLines.norm(cs?.tone), gentle: !!cs?.gentle });
}));

// Vitamins and minerals for one day (min-max range per nutrient, "not enough data" instead of misleading zeros) and the week view.
router.get('/micro', cacheGet(), wrap(async (req, res) => {
  const date = req.query.date ? v.date(req.query.date, 'date') : todayUtc();
  res.json({ success: true, ...(await microForDay(req.user.id, date)) });
}));
router.get('/micro/weekly', cacheGet(), wrap(async (req, res) => {
  const end = req.query.end ? v.date(req.query.end, 'end') : todayUtc();
  res.json({ success: true, ...(await microForWeeks(req.user.id, end)) });
}));

router.get('/achievements', cacheGet(), wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  const uid = req.user.id;
  const profile = await Profile.findOne({ userId: uid }).lean();
  const [{ days }, totals] = await Promise.all([
    buildHistory(uid, clampFrom(profile, addDays(today, -399)), today),   // fresh start: badges and streaks count from the reset day
    lifetimeTotals(uid, profile),
  ]);
  res.json({ success: true, ...buildAchievements({ days, totals, goals: profile?.goals, today }), totals });
}));

// Trailing 7 days ending on `end` (default: today) vs the 7 days before that, plus nutrient averages vs targets.
router.get('/weekly', cacheGet(), wrap(async (req, res) => {
  const end = req.query.end ? v.date(req.query.end, 'end') : todayUtc();
  const profile = await Profile.findOne({ userId: req.user.id }).lean();
  const { summary, nutrients } = await weeklyDigest().weeklyBundle(req.user.id, end, profile);
  res.json({ success: true, ...summary, nutrients });
}));

// Is the scale moving the way the goal says it should? (needs ~3 weigh-ins over two weeks)
router.get('/plateau', cacheGet(), wrap(async (req, res) => {
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  const profile = await Profile.findOne({ userId: req.user.id }).lean();
  res.json({ success: true, ...(await weeklyDigest().plateauFor(req.user.id, today, profile, dailyTarget(profile))) });
}));

// Email myself this week's summary right now (weekly emails themselves are opt-in via PATCH /api/profile { notify: { weeklyEmail } }).
const emailLimiter = rateLimit({ windowMs: 60 * 60_000, max: 5, keyFn: (req) => `weekly-mail|${req.user?.id || req.ip}`, message: 'Too many emails. Try again later.' });
router.post('/weekly/email', emailLimiter, wrap(async (req, res) => {
  const end = req.body?.end ? v.date(req.body.end, 'end') : todayUtc();
  const d = await weeklyDigest().digestFor(req.user.id, end);
  if (!d) throw new HttpError(404, 'Account not found');
  await sendMail({ to: d.user.email, subject: d.subject, text: d.text, html: d.html, headers: d.headers });
  res.json({ success: true, message: `Sent to ${d.user.email}` });
}));

module.exports = router;
