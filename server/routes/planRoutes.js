// The north-star plan and everything that hangs under it: trend weight + corridor, the fat-loss score, over-day help,
// outcome badges, pattern insights, the what-if simulator, rewards, events, maintenance breaks and the safety layer.
const { planOf, withTargetDirection } = require('../lib/weightGoal');
const { getState } = require('../lib/coachState');
const { trackDietStart } = require('../lib/dietStart');
const express = require('express');
const { WEIGHT_MIN_KG, WEIGHT_MAX_KG } = require('../lib/weightRange');
const { eventExtraMap } = require('../lib/eventExtra');
const crypto = require('crypto');
const Profile = require('../models/Profile');
const FoodLog = require('../models/FoodLog');
const Food = require('../models/Food');
const HealthLog = require('../models/HealthLog');
const MealPlan = require('../models/MealPlan');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { addDays, diffDays, todayUtc } = require('../lib/dates');
const { catalogueFoods } = require('../lib/foodCache');
const { loadCore, corridorPlan } = require('../lib/planData');
const { weightProgress, KCAL_PER_KG, safetyReasons, safetyNotice, paceOf } = require('../lib/energy');
const { smoothTrend, buildTrend, trendRate, maxSafeWeeklyLossKg, planTrendKg } = require('../lib/trendWeight');
const { resolveStart, startChoice } = require('../lib/planStart');
const { estimateWeight, analysisRate, estimateNote } = require('../lib/weightEstimate');
const { weeklyScore } = require('../lib/fatLossScore');
const { overStatus, rootCauses, localHour } = require('../lib/overDays');
const { walkKcal } = require('../lib/overEngine');
const { buildOutcomeBadges, weeklyFlags, cumulativeDeficit } = require('../lib/outcomes');
const { derivePlan, rewardLadder, breakAdvice, eventAdvice, focusProgress, adherenceOf } = require('../lib/northStar');
const { safetyReport } = require('../lib/safety');
const { buildPatterns } = require('../lib/patterns');
const { whatIf } = require('../lib/whatIf');
const { navyBodyFat } = require('../lib/bodyFat');
const { rescueDay } = require('../lib/mealBuilder');
const { loadPlanContext } = require('../lib/planContext');
const { intakeAdvice } = require('../lib/intakeAdvice');
const { buildDietDay, adoptFood } = require('../lib/healthyDiet');
const { oilKcal } = require('../lib/oil');
const { computeStreaks } = require('../lib/streaks');
const { startBreak, endBreak, breakExpired } = require('../lib/planState');
const CoachState = require('../models/CoachState');
const { markForecastStale } = require('../lib/coachDirty');
const { clampFrom, clampFilter, foodDatesFor } = require('../lib/analysisWindow');
const { loadDaySlots, protectedMeals, placeDayRows } = require('../lib/dayClear');

const { s, body } = require('../lib/schema');
const router = express.Router();
/** Persistent very-low days or low/high swings over the last two weeks: used only for a kind, supportive notice (lib/bodyAnalysis.js). */
const restrictionOf = (core, today) => {
  const E = require('../lib/energy');
  return require('../lib/bodyAnalysis').restrictionPattern({ days: core.days.filter((d) => d.date <= today), target: E.dailyTarget(core.profile), floor: E.calorieFloorOf(core.profile) });
};
router.use(requireAuth);

const todayOf = (req) => (req.query.today ? v.date(req.query.today, 'today') : todayUtc());
const r1 = (x) => Math.round(x * 10) / 10;
const newId = () => crypto.randomBytes(5).toString('hex');

/** Trend weight series from every weigh-in (the profile weight is the fallback when there are none). */
function trendInputs(core) {
  const weights = core.weights.length ? core.weights : (core.profile.currentWeightKg && core.days.length ? [{ date: core.days[core.days.length - 1].date, weightKg: core.profile.currentWeightKg }] : []);
  return { weights, series: smoothTrend(weights) };
}

async function ensureProfile(uid) { return (await Profile.findOne({ userId: uid }).lean()) || (await Profile.create({ userId: uid })).toObject(); }

// GET /api/plan — the plan, how far along it is, this week's focus habits, rewards, events, break advice and the safety state.
router.get('/', wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  let profile = await ensureProfile(uid);
  if (breakExpired(profile, today)) { await Profile.updateOne({ userId: uid }, { $set: endBreak(profile, today) }); profile = await ensureProfile(uid); }
  // One mechanism: the coach's break window is the truth. A mirror left behind (break undone in the coach) is cleared.
  if (profile.plan?.breakUntil && !(profile.plan.breakPrev && profile.plan.breakPrev.mode)) {
    const cs = await CoachState.findOne({ userId: uid }).select('dietBreak').lean();
    if (!(cs && cs.dietBreak && cs.dietBreak.to && cs.dietBreak.from <= today && cs.dietBreak.to >= today)) { await Profile.updateOne({ userId: uid }, { $set: endBreak(profile, today) }); profile = await ensureProfile(uid); }
  }
  const core = await loadCore(uid, today);
  const plan = planOf(profile);
  const { series } = trendInputs(core);
  const last = series[series.length - 1];
  const wp = plan.active && plan.startKg && plan.targetKg && last ? weightProgress({ startKg: plan.startKg, currentKg: planTrendKg(plan, core.weights, last.trendKg), targetKg: plan.targetKg, paceKgPerWeek: plan.paceKg }) : null;
  const lost = wp ? wp.exact.doneKg : 0; // same kg-done as the Home card and the journey (one formula)
  const total = wp ? wp.exact.totalKg : 0;
  const rate = trendRate(series, today);
  const safety = safetyReport({ profile: core.profile, trendRate: rate, avgIntake7: avgIntake(core.days, today), loggedDays7: core.days.filter((d) => d.date > addDays(today, -7) && d.calories > 0).length, restriction: restrictionOf(core, today) });
  const weeksSince = plan.active ? diffDays(plan.lastBreakEnd && plan.lastBreakEnd > plan.startDate ? plan.lastBreakEnd : plan.startDate, today) / 7 : 0;
  const onBreak = !!plan.breakUntil && plan.breakUntil >= today;
  res.json({
    success: true,
    plan: { active: !!plan.active, startKg: plan.startKg, startDate: plan.startDate, targetKg: plan.targetKg, byDate: plan.byDate, paceKg: plan.paceKg, focus: plan.focus || [], events: plan.events || [], breakUntil: onBreak ? plan.breakUntil : '' },
    progress: plan.active ? { lostKg: r1(lost), totalKg: r1(total), pct: total ? Math.min(100, Math.round((lost / total) * 100)) : 0, trendKg: last?.trendKg ?? null, daysLeft: plan.byDate ? diffDays(today, plan.byDate) : null } : null,
    focus: focusProgress(plan.focus, core.days, core.targets, core.sleep, core.strengthDates, today),
    rewards: rewardLadder(plan.rewards || [], safety.pauseWeightRewards ? 0 : lost),
    break: breakAdvice({ weeksSince, onBreak }),
    event: eventAdvice(plan.events || [], today, core.target, core.floor),
    safety,
    adjustedTarget: Math.max(core.floor, core.target + (eventAdvice(plan.events || [], today, core.target, core.floor).adjust || 0)),
    target: core.target,
  });
}));

function avgIntake(days, today) {
  const w = days.filter((d) => d.date > addDays(today, -7) && d.calories > 0);
  return w.length ? w.reduce((s, d) => s + d.calories, 0) / w.length : null;
}

// PUT /api/plan { targetKg, byDate } — "lose 6 kg by March". Derives a safe pace and three focus habits; also sets the goal weight and pace.
router.put('/', wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  const profile = await ensureProfile(uid);
  const targetKg = v.number(req.body?.targetKg, 'targetKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG });
  const byDate = req.body?.byDate ? v.date(req.body.byDate, 'byDate') : '';
  if (byDate && byDate <= today) throw new HttpError(400, 'Pick a date in the future');
  if (!(profile.currentWeightKg > 0)) throw new HttpError(400, 'Add your current weight first');
  if (targetKg < profile.currentWeightKg && safetyReasons(profile).length) throw new HttpError(400, safetyNotice(profile).text);
  const core = await loadCore(uid, today);
  const input = { currentKg: profile.currentWeightKg, targetKg, byDate, today, heightCm: profile.heightCm, adherence: adherenceOf(core.days, core.targets, core.sleep, core.strengthDates, today) };
  let derived = derivePlan(input);
  if (derived.ok && derived.direction === 'lose') {
    const plain = profile.toObject ? profile.toObject() : profile;
    const usable = paceOf({ ...plain, goals: { ...plain.goals, targetWeightKg: targetKg, targetDirection: 'lose', weeklyPaceKg: derived.paceKg, buildMode: false, calorieMode: 'auto' } }, derived.paceKg);
    if (usable < derived.paceKg) derived = derivePlan({ ...input, maxPaceKg: usable });
  }
  if (!derived.ok) throw new HttpError(400, derived.reason);
  const useSafe = req.body?.useSafeDate === true && derived.suggestedDate;
  const start = resolveStart({ plan: profile.plan, requested: req.body?.startMode, currentKg: profile.currentWeightKg, today });
  const set = {
    'plan.active': true, 'plan.startKg': start.startKg, 'plan.startDate': start.startDate,
    'plan.byDate': useSafe ? derived.suggestedDate : byDate || derived.suggestedDate || '', 'plan.focus': derived.focus,
    'goals.targetWeightKg': targetKg, 'goals.customTargetWeightKg': targetKg, 'goals.phase': '', 'goals.weeklyPaceKg': derived.paceKg, 'goals.buildMode': false,
  };
  withTargetDirection(set, profile.currentWeightKg);
  await Profile.updateOne({ userId: uid }, { $set: set }, { upsert: true });
  await trackDietStart(uid, profile, today);
  await markForecastStale(CoachState, req.user.id);
  res.json({ success: true, derived, plan: { ...set, 'plan.targetKg': targetKg, 'plan.paceKg': derived.paceKg }, startMode: start.mode }); // response keeps its old shape
}));

// Preview without saving: what pace and date would this goal mean?
router.get('/preview', wrap(async (req, res) => {
  const today = todayOf(req); const profile = await ensureProfile(req.user.id);
  const derived = derivePlan({ currentKg: profile.currentWeightKg, targetKg: v.number(req.query.targetKg, 'targetKg', { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG }), byDate: req.query.byDate ? v.date(req.query.byDate, 'byDate') : '', today, heightCm: profile.heightCm });
  res.json({ success: true, derived, startChoice: startChoice({ plan: profile.plan, currentKg: profile.currentWeightKg, today }) });
}));

router.patch('/focus', body(s.object({ focus: s.required(s.array(s.string({ max: 20 }), { max: 3 })) })), wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.focus) ? req.body.focus.filter((x) => typeof x === 'string').slice(0, 3) : null;
  const ok = ['logging', 'protein', 'steps', 'water', 'sleep', 'strength'];
  if (!ids || ids.some((x) => !ok.includes(x))) throw new HttpError(400, 'Choose up to three focus habits');
  await Profile.updateOne({ userId: req.user.id }, { $set: { 'plan.focus': ids } });
  res.json({ success: true, focus: ids });
}));

// ---- rewards the person chooses (never food)
router.post('/rewards', wrap(async (req, res) => {
  const profile = await ensureProfile(req.user.id);
  if ((profile.plan?.rewards || []).length >= 8) throw new HttpError(400, 'You can set up to 8 rewards');
  const reward = { id: newId(), atKg: v.number(req.body?.atKg, 'atKg', { min: 0.1, max: 200 }), text: v.string(req.body?.text, 'text', { max: 80, required: true }), claimedAt: '' };
  await Profile.updateOne({ userId: req.user.id }, { $push: { 'plan.rewards': reward } });
  res.status(201).json({ success: true, reward });
}));
router.post('/rewards/:id/claim', wrap(async (req, res) => {
  const today = todayOf(req);
  const r = await Profile.updateOne({ userId: req.user.id, 'plan.rewards.id': req.params.id }, { $set: { 'plan.rewards.$.claimedAt': today } });
  if (!r.matchedCount) throw new HttpError(404, 'Reward not found');
  res.json({ success: true });
}));
router.delete('/rewards/:id', wrap(async (req, res) => {
  await Profile.updateOne({ userId: req.user.id }, { $pull: { 'plan.rewards': { id: req.params.id } } });
  res.json({ success: true });
}));

// ---- event mode
router.post('/events', wrap(async (req, res) => {
  const profile = await ensureProfile(req.user.id);
  if ((profile.plan?.events || []).length >= 10) throw new HttpError(400, 'You can plan up to 10 events');
  const startDate = v.date(req.body?.startDate, 'startDate'); const endDate = req.body?.endDate ? v.date(req.body.endDate, 'endDate') : startDate;
  if (endDate < startDate) throw new HttpError(400, 'The end date must not be before the start');
  const event = { id: newId(), title: v.string(req.body?.title, 'title', { max: 60, required: true }), startDate, endDate };
  await Profile.updateOne({ userId: req.user.id }, { $push: { 'plan.events': event } });
  res.status(201).json({ success: true, event });
}));
router.delete('/events/:id', wrap(async (req, res) => {
  await Profile.updateOne({ userId: req.user.id }, { $pull: { 'plan.events': { id: req.params.id } } });
  res.json({ success: true });
}));

// ---- maintenance break
router.post('/break', body(s.object({ action: s.string({ max: 10, oneOf: ['start', 'end'] }), days: s.number({ min: 1, max: 14 }), today: s.date() })), wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  const profile = await ensureProfile(uid);
  const state = () => getState(uid);
  if (req.body?.action === 'end') {
    const set = endBreak(profile, today);
    if (set) await Profile.updateOne({ userId: uid }, { $set: set });
    const st = await state(); st.dietBreak = { kind: '', from: '', to: '' }; await st.save(); // the same window the coach reads
    return res.json({ success: true, ended: !!set });
  }
  const r = startBreak(profile, today, req.body?.days);
  if (!r.ok) throw new HttpError(400, r.reason);
  if (r.set) await Profile.updateOne({ userId: uid }, { $set: r.set });
  if (r.window) { const st = await state(); st.dietBreak = r.window; await st.save(); }
  res.json({ success: true, until: r.until, maintenance: r.maintenance, measured: !!r.measured });
}));

router.patch('/safety', wrap(async (req, res) => {
  const hide = v.bool(req.body?.hideNumbers, 'hideNumbers');
  await Profile.updateOne({ userId: req.user.id }, { $set: { 'safety.hideNumbers': hide } }, { upsert: true });
  res.json({ success: true, hideNumbers: hide });
}));

// ---- trend weight + corridor
router.get('/trend', wrap(async (req, res) => {
  const today = todayOf(req);
  const core = await loadCore(req.user.id, today, { historyDays: 2 });
  const { weights } = trendInputs(core);
  const t = buildTrend({ weights, plan: corridorPlan(core.profile), today });
  const limit = maxSafeWeeklyLossKg(core.profile.currentWeightKg);
  res.json({ success: true, ...t, maxSafeWeeklyLossKg: limit });
}));

// ---- graded fat-loss score on the weekly average
router.get('/score', wrap(async (req, res) => {
  const today = todayOf(req);
  const core = await loadCore(req.user.id, today, { historyDays: 14 });
  res.json({ success: true, ...weeklyScore(core.days, core.targets, today, core.sleep), caloriesTarget: core.target });
}));

// ---- over-calorie days: tiers, spread correction, root causes
router.get('/over-days', wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  const tz = Number.isFinite(Number(req.query.tz)) ? Number(req.query.tz) : 0;
  const core = await loadCore(uid, today, { historyDays: 35 });
  const { series } = trendInputs(core);
  // Real weigh-ins first. If the last one is old (or there is none), what the food log implies since then stands in, for analysis only.
  const measured = core.weights.length >= 2 ? trendRate(series, today) : null;
  const estimate = estimateWeight({ days: core.days, weights: core.weights, profile: core.profile, today });
  const { ratePerWeek: rate, source: rateSource } = analysisRate({ measuredRate: measured, lastWeighIn: core.weights.length ? core.weights[core.weights.length - 1].date : null, today, estimate });
  const extras = await eventExtraMap(uid, core.days.map((d) => d.date), core.profile);
  const days = core.days.map((d) => ({ date: d.date, calories: d.calories, caloriesBurned: d.caloriesBurned, eventExtra: extras[d.date] || 0, complete: d.complete }));
  const paceKg = core.profile.goals?.weeklyPaceKg || 0.5;
  // ONE engine decides (weekly ledger: capped credit, unlogged = unknown, partial spread, floor held). The planner uses the same numbers.
  const adv = intakeAdvice({ days, target: core.target, floor: core.floor, today, direction: core.direction, weightTrendPerWeek: rate, weightTrendSource: rateSource || 'scale', profile: core.profile, hour: localHour(Date.now(), tz), paceKg });
  const since = core.profile.dayTickSince;
  const finished = days.filter((d) => d.calories > core.target || (d.complete !== false && (d.complete === true || !since || d.date < since)));
  const status = overStatus({ days: finished, target: core.target, today, direction: core.direction, paceKg, weightTrendPerWeek: rateSource === 'scale' ? rate : null });
  const tier = adv.tier;
  let causes = null;
  if (tier === 'week' || tier === 'streak') {
    const rows = await FoodLog.find(clampFilter(core.profile, { userId: uid, date: { $gt: addDays(today, -28), $lte: today } })).select('date mealType foodName createdAt trigger nutritionTotal').lean();
    causes = rootCauses({ rows: rows.map((r) => ({ date: r.date, mealType: r.mealType, foodName: r.foodName, createdAt: r.createdAt, trigger: r.trigger, calories: Number(r.nutritionTotal?.calories || 0) })), days: core.days.map((d) => ({ date: d.date, calories: d.calories })).filter((d) => d.date > addDays(today, -28)), target: core.target, tzOffsetMin: tz });
  }
  const easierPace = adv.needsEasierPace && paceKg > 0.25 ? (paceKg > 0.5 ? 0.5 : Math.max(0.25, Math.round((paceKg - 0.25) * 100) / 100)) : (status.easierPace || null);
  const easierTarget = easierPace && core.energy ? Math.max(core.floor, Math.round((core.energy.tdee - (easierPace * KCAL_PER_KG) / 7) / 10) * 10) : null;
  const advice = adv.level === 'none' ? null : { level: adv.level, headline: adv.headline, detail: adv.detail, perDay: adv.perDay, days: adv.days, startDate: adv.startDate, skipCut: adv.skipCut, todayTarget: adv.todayTarget, tomorrowTarget: adv.tomorrowTarget, runDays: adv.runDays, weekExcess: adv.weekExcess, lastExcess: adv.lastExcess, ledger: adv.ledger };
  // `correction` kept for older app builds: derived from the same advice, so nothing contradicts.
  const correction = advice ? { perDay: adv.perDay, days: adv.days, newTarget: core.target - adv.perDay, recovers: adv.ledger.recovered, safe: !adv.skipCut, note: adv.skipCut ? adv.headline : adv.detail } : null;
  res.json({ success: true, engine: 'ledger-v1', walkKcal: walkKcal(core.profile.currentWeightKg), ...status, tier, runDays: adv.runDays, overDays7: adv.overDays7, message: adv.message || status.message, cause: adv.cause || (tier === 'week' || tier === 'streak' ? status.cause : null), easierPace, target: core.target, correction, causes, easierTarget, trendPerWeek: rate, trendSource: rateSource, weightEstimate: estimate ? { ...estimate, note: estimateNote(estimate, { direction: core.direction }) } : null, advice });
}));

// ---- gentle one-day plan from the planner
router.post('/rescue-day', wrap(async (req, res) => {
  const uid = req.user.id;
  const date = v.date(req.body?.date, 'date');
  const today = req.body?.today ? v.date(req.body.today, 'today') : todayUtc();
  if (date < today) throw new HttpError(400, 'That day is over. Past days cannot be planned.');
  const core = await loadCore(uid, today, { historyDays: 2 });
  if (!core.ranges) throw new HttpError(400, 'Add your height, age and weight first so we can size the day');
  const [shared, mine, recent, logged] = await Promise.all([
    catalogueFoods(Food), Food.find({ userId: uid, hidden: { $ne: true } }).limit(2000).lean(), FoodLog.find({ userId: uid }).sort({ createdAt: -1 }).limit(120).select('foodId').lean(),
    FoodLog.find({ userId: uid, date }).select('mealType nutritionTotal').lean(),
  ]);
  // Anything already logged on that day is fixed: those meals are not re-planned and their kcal / protein come off the day's budget.
  const eaten = logged.reduce((a, l) => ({ calories: a.calories + Number(l.nutritionTotal?.calories || 0), protein: a.protein + Number(l.nutritionTotal?.protein || 0) }), { calories: 0, protein: 0 });
  // Same rule as Plan my week: an eaten meal is fixed, a LOCKED meal stays exactly as it is (and its kcal / protein stay on the day's budget).
  const slots = await loadDaySlots({ MealPlan, FoodLog }, uid, date);
  const fixedMeals = [...new Set([...logged.map((l) => l.mealType), ...slots.done])];
  const lockedMeals = [...slots.locked].filter((m) => !fixedMeals.includes(m));
  const pc = await loadPlanContext(uid, { today, profile: core.profile });
  const safeFoods = pc.excluder.empty ? [...mine, ...shared] : pc.excluder.keep(pc.decorate([...mine, ...shared]), (f) => f.name, (f) => ({ ingredients: f.ingredients }));
  // The card's trimmed number (engine advice) wins when sent, but only inside the safe band: never below the floor, never above the normal target.
  const asked = Number(req.body?.goal);
  const dayTarget = Number.isFinite(asked) && asked > 0 ? Math.min(core.target, Math.max(core.floor, Math.round(asked))) : core.target;
  const kept = protectedMeals(slots);
  const day = rescueDay({
    foods: safeFoods, target: dayTarget, floor: core.floor, ranges: core.ranges, recentIds: new Set(recent.map((r) => String(r.foodId))),
    eaten: { calories: eaten.calories + slots.lockedTotals.calories, protein: eaten.protein + slots.lockedTotals.protein },
    fixedMeals: [...new Set([...fixedMeals, ...kept])],
  });
  if (!day.plan.length) throw new HttpError(422, new Set([...fixedMeals, ...kept]).size >= 4 ? 'Every meal of that day is already logged or kept, so there is nothing left to plan.' : 'Not enough foods to build a plan yet. Log a few meals first');
  // Make room: pending, unlocked rows of the meals about to be planned go (Plan my week, by hand or an earlier gentle day), plus any earlier gentle-day row.
  const { items } = await placeDayRows({ MealPlan }, uid, slots, day.plan.map((p) => ({ userId: uid, date, rescue: true, mealType: p.mealType, foodId: p.foodId, foodName: p.foodName, quantity: p.quantity, servingUnit: p.servingUnit, calories: p.calories, protein: p.protein, fiber: p.fiber })), (p) => !!p.rescue);
  res.status(201).json({ success: true, goal: day.goal, totalCalories: day.totalCalories, totalProtein: day.totalProtein, eatenCalories: Math.round(eaten.calories), remaining: day.remaining, fixedMeals, lockedMeals, lockedCalories: Math.round(slots.lockedTotals.calories), items });
}));

// ---- a balanced, varied healthy day built from a curated food pool (not limited to what the person has logged)
const dietOf = (x) => (['v', 'e', 'n'].includes(x) ? x : 'v');
async function dietDayFor(req, src) {
  const uid = req.user.id;
  const today = todayOf(req);
  const date = src.date ? v.date(src.date, 'date') : today;
  const core = await loadCore(uid, today, { historyDays: 2 });
  const pc = await loadPlanContext(uid, { today, profile: core.profile });
  const diet = ['v', 'e', 'n'].includes(src.diet) ? src.diet : (pc.settings.diet || 'v'), variant = Math.max(0, Math.min(50, Number(src.variant) || 0));
  const day = buildDietDay({ target: core.target || 1800, proteinGoal: core.ranges?.protein?.goal || 0, floor: core.floor, diet, seed: `${date}|${variant}`, excluder: pc.excluder });
  return { date, diet, variant, needsProfile: !core.ranges, ...day };
}
router.get('/diet-day', wrap(async (req, res) => { res.json({ success: true, ...(await dietDayFor(req, req.query)) }); }));
router.post('/diet-day/apply', body(s.object({ date: s.date(), diet: s.string({ max: 1, oneOf: ['v', 'e', 'n'] }), variant: s.number({ min: 0, max: 50 }), today: s.date() })), wrap(async (req, res) => {
  const uid = req.user.id;
  const day = await dietDayFor(req, req.body || {});   // rebuilt on the server: never trusts client-sent items
  // Same rule as Plan my week: eaten and locked meals keep their slot; pending, unlocked rows of the other meals are replaced.
  const slots = await loadDaySlots({ MealPlan, FoodLog }, uid, day.date);
  const kept = protectedMeals(slots);
  const planMeals = day.meals.filter((m) => !kept.has(m.mealType));   // no stray foods are added to the person's list for a meal that is kept
  const rows = [];
  for (const m of planMeals) for (const it of m.items) {
    const food = await adoptFood(Food, uid, it.name);
    if (!food) continue;
    rows.push({ userId: uid, date: day.date, mealType: m.mealType, foodId: food._id, foodName: food.name, quantity: it.qty, servingUnit: food.servingUnit, calories: it.kcal, protein: it.protein, fiber: it.fiber, why: 'Healthy day' });
  }
  const { items } = await placeDayRows({ MealPlan }, uid, slots, rows, (p) => p.why === 'Healthy day');
  const skippedMeals = day.meals.filter((m) => kept.has(m.mealType)).map((m) => m.mealType);
  res.status(201).json({ success: true, date: day.date, count: items.length, totals: day.totals, skippedMeals });
}));

// ---- outcome badges, body composition
router.get('/outcomes', wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  const core = await loadCore(uid, today, { historyDays: 200 });
  const profile = core.profile; const plan = planOf(profile);
  const { series } = trendInputs(core);
  const last = series[series.length - 1];
  const rate = trendRate(series, today);
  const safety = safetyReport({ profile, trendRate: rate, avgIntake7: avgIntake(core.days, today), loggedDays7: core.days.filter((d) => d.date > addDays(today, -7) && d.calories > 0).length, restriction: restrictionOf(core, today) });
  const tape = await HealthLog.find(clampFilter(profile, { userId: uid, type: { $in: ['waist', 'hips', 'neck'] } })).sort({ date: 1, createdAt: 1 }).select('type date value').lean();
  const by = (t) => tape.filter((x) => x.type === t);
  const first = (t) => by(t)[0]?.value ?? null, latest = (t) => by(t).slice(-1)[0]?.value ?? null;
  const foodDates = await foodDatesFor(uid, profile);
  const streaks = computeStreaks(foodDates, today, { freeze: true });
  const startKg = plan.active && plan.startKg ? plan.startKg : (series[0]?.trendKg ?? null);
  const sinceStart = plan.active && plan.startDate ? core.days.filter((d) => d.date >= plan.startDate) : core.days.slice(-90);
  const maintenance = core.energy?.tdee || 0;
  const flags = weeklyFlags(core.days, core.strengthDates, core.targets.protein, today);
  const out = buildOutcomeBadges({
    direction: safety.pauseWeightRewards ? 'maintain' : core.direction, startKg, trendKg: planTrendKg(plan, core.weights, last?.trendKg ?? null),
    startWaistCm: first('waist'), waistCm: latest('waist'), deficitKcal: cumulativeDeficit(sinceStart, maintenance, core.floor),
    proteinWeeks: flags.proteinWeeks, muscleWeeks: flags.muscleWeeks, comebacks: streaks.comebacks,
  });
  const bf = (w, n, h) => navyBodyFat({ sex: profile.sex, heightCm: profile.heightCm, waistCm: w, neckCm: n, hipCm: h });
  const bodyFat = { current: bf(latest('waist'), latest('neck'), latest('hips')), start: bf(first('waist'), first('neck') ?? latest('neck'), first('hips') ?? latest('hips')) };
  bodyFat.change = bodyFat.current !== null && bodyFat.start !== null ? r1(bodyFat.current - bodyFat.start) : null;
  res.json({ success: true, ...out, bodyFat, tape: { waist: { start: first('waist'), now: latest('waist') }, hips: { start: first('hips'), now: latest('hips') } }, streak: { weekly: streaks.weekly, comeback: streaks.comeback, comebacks: streaks.comebacks, lapsed: streaks.lapsed }, safety: { level: safety.level, pauseWeightRewards: safety.pauseWeightRewards } });
}));

// ---- personal pattern insights
router.get('/patterns', wrap(async (req, res) => {
  const today = todayOf(req); const uid = req.user.id;
  const core = await loadCore(uid, today, { historyDays: 90 });
  const meals = await FoodLog.find(clampFilter(core.profile, { userId: uid, date: { $gt: addDays(today, -90), $lte: today } })).select('date mealType').lean();
  const insights = buildPatterns({ days: core.days, sleep: core.sleep, meals, target: core.target });
  res.json({ success: true, insights, hasSleep: Object.keys(core.sleep).length > 0 });
}));

// ---- what-if
router.get('/what-if', wrap(async (req, res) => {
  const today = todayOf(req);
  const profile = await ensureProfile(req.user.id);
  const { series } = trendInputs(await loadCore(req.user.id, today, { historyDays: 2 }));
  const current = series.length ? series[series.length - 1].trendKg : profile.currentWeightKg;
  const out = whatIf({ currentKg: current, targetKg: profile.goals?.targetWeightKg, paceKg: profile.goals?.weeklyPaceKg || 0.5, extraKcal: v.number(req.query.extraKcal, 'extraKcal', { min: 0, max: 10000, required: false, def: 0 }), repeatsPerWeek: v.number(req.query.repeats, 'repeats', { min: 0, max: 14, required: false, def: 0 }), today });
  res.json({ success: true, result: out });
}));

// ---- hidden oil (teaspoons) for a day
router.get('/oil', wrap(async (req, res) => {
  const date = v.date(req.query.date, 'date');
  const rows = await HealthLog.find({ userId: req.user.id, type: 'oil', date }).sort({ createdAt: -1 }).lean();
  const tsp = rows.reduce((s, r) => s + r.value, 0);
  res.json({ success: true, tsp: r1(tsp), kcal: oilKcal(tsp), entries: rows });
}));

module.exports = router;
