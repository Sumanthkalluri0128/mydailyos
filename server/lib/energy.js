// GENERATED from packages/shared/src/energy.js. Do not edit this copy: change the source, then run: node tools/syncShared.mjs
// ONE energy, target and progress model for the server, the website and the phone.
//   resolveTargets(profile)  -> calories, macros, ranges, water, steps for the chosen body goal. Every screen reads THIS.
//   weightProgress(...)      -> kg done / to go / % / weeks left. Every progress card reads THIS.

const ACTIVITY_MULTIPLIER = { sedentary: 1.2, light: 1.375, moderate: 1.55, very_active: 1.725, extra_active: 1.9 };
const SEDENTARY = ACTIVITY_MULTIPLIER.sedentary;
const KCAL_PER_KG = 7700;          // ~energy in 1 kg of body weight
const KCAL_PER_STEP_PER_KG = 0.0005; // 10,000 steps at 70 kg ≈ 350 kcal
const DEFAULT_TARGET = 1800;

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** The fastest loss we recommend: 1 % of body weight a week, never above 1 kg. ONE definition (lib/trendWeight.js re-exports it). */
function maxSafeWeeklyLossKg(weightKg) {
  const w = n(weightKg);
  if (!(w > 0)) return 1;
  return Math.min(1, Math.round(w * 0.01 * 100) / 100);
}

/** The fastest GAIN we recommend: 0.5 % of body weight a week, between 0.1 and 0.5 kg (a lean gain; faster is mostly fat). Same idea as the loss limit above. */
function maxSafeWeeklyGainKg(weightKg) {
  const w = n(weightKg);
  if (!(w > 0)) return 0.25;
  return Math.max(0.1, Math.min(0.5, Math.round(w * 0.005 * 100) / 100));
}

/** Within this many kg of the goal the daily deficit / surplus fades out smoothly (a ramp from the full gap at BAND to nothing at the +-0.4 kg "maintain" line). */
const GOAL_BAND_KG = 1.5;
const GOAL_EDGE_KG = 0.4;

/** Build mode (goals.buildMode, saved by the Body plan; it has no goal weight): eat above maintenance by this much. */
const BUILD_SURPLUS_KCAL = 250;
/** The weekly pace Build mode saves (about BUILD_SURPLUS_KCAL a day). The coach and the person move goals.weeklyPaceKg from there. */
const BUILD_PACE_KG = Math.round(((BUILD_SURPLUS_KCAL * 7) / KCAL_PER_KG) * 100) / 100;
/** The Build surplus stops here and the plan asks for a review. */
const BUILD_BMI_LIMIT = 23;   // the Indian / Asian overweight line (WHO's general line is 25)
/** A planned cut is never more than this share of maintenance, so a large body is not given a very deep cut. */
const MAX_DEFICIT_SHARE = 0.25;
/** A goal weight the person set wins over Build mode. */
const isBuilding = (p) => !!(p && p.goals && p.goals.buildMode === true && !(n(p.goals.targetWeightKg) > 0));

/** Fat never goes below this many grams per kg of body weight (hormones and vitamin absorption), whatever the percentage says. */
const FAT_MIN_G_PER_KG = 0.6;
/** Daily fibre floor in grams (the usual 25-38 g range: men 30, women 25). It beats 14 g per 1,000 kcal on a cut. */
const FIBRE_FLOOR_G = { male: 30, female: 25, other: 28 };
/**
 * How much of the MEASURED maintenance (what your food log and your weight trend say you burn) steers the plan. The weight is by confidence;
 * low confidence is ignored. The measured/formula ratio is clamped so one noisy month can never move maintenance more than 20 %.
 */
const MEASURED = { weight: { high: 0.6, medium: 0.35 }, minRatio: 0.8, maxRatio: 1.2 };

/** Whole years between a "YYYY-MM-DD" date of birth and `now`; null when there is no usable date. */
function ageFromDob(dob, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCMonth() !== mo - 1 || born.getUTCDate() !== d) return null; // 31 February and the like
  const t = new Date(now);
  const before = t.getMonth() + 1 < mo || (t.getMonth() + 1 === mo && t.getDate() < d);
  const age = t.getFullYear() - y - (before ? 1 : 0);
  return age >= 0 && age <= 130 ? age : null;
}

/** Age now: the age saved on `ageSetAt` plus the whole years since. A profile without `ageSetAt` keeps the saved age. */
function ageNow(p, now = Date.now()) {
  const fromDob = ageFromDob(p && p.dateOfBirth, now);
  if (fromDob !== null) return fromDob;
  const a = n(p && p.age);
  const set = p && p.ageSetAt ? Date.parse(p.ageSetAt) : NaN;
  if (!(a > 0) || !Number.isFinite(set) || now <= set) return a;
  return a + Math.floor((now - set) / (365.25 * 86400000));
}

/**
 * Formula maintenance moved toward the measured maintenance. `m` = profile.measuredTdee = { ratio, confidence } where ratio = measured / formula
 * when it was measured (the server refreshes it daily from the food log and the weight trend: lib/measuredMaintenance.js). Using the RATIO
 * keeps it right when weight or the activity level changes after the reading.
 */
function blendTdee(formulaTdee, m) {
  const f = n(formulaTdee);
  const w = (m && MEASURED.weight[m.confidence]) || 0;
  const r = Math.min(MEASURED.maxRatio, Math.max(MEASURED.minRatio, n(m && m.ratio)));
  if (!(f > 0) || !w || !(n(m && m.ratio) > 0)) return { tdee: Math.round(f), formulaTdee: Math.round(f), measured: false, measuredWeight: 0, measuredRatio: null };
  return { tdee: Math.round(f * (1 + w * (r - 1))), formulaTdee: Math.round(f), measured: true, measuredWeight: w, measuredRatio: Math.round(r * 1000) / 1000 };
}

/** Mifflin-St Jeor resting energy. null when weight/height/age are missing. 'other'/unspecified uses the midpoint. */
function bmr({ weightKg, heightCm, ageYears, sex } = {}) {
  const w = n(weightKg), h = n(heightCm), a = n(ageYears);
  if (!(w > 0 && h > 0 && a > 0)) return null;
  const base = 10 * w + 6.25 * h - 5 * a;
  return sex === 'male' ? base + 5 : sex === 'female' ? base - 161 : base - 78;
}

/**
 * Which way the saved goal weight was meant to go: 'lose', 'gain' or ''. Saved with the target (goals.targetDirection). Older profiles
 * are read from the weight the plan started at. Once the weight passes the goal, the plan holds instead of turning a cut into a gain.
 */
function targetDirectionOf(p) {
  const g = (p && p.goals) || {};
  if (g.targetDirection === 'lose' || g.targetDirection === 'gain') return g.targetDirection;
  const start = n(p && p.plan && p.plan.startKg), t = n(g.targetWeightKg) || n(g.customTargetWeightKg);
  return start > 0 && t > 0 ? (t < start - 0.4 ? 'lose' : t > start + 0.4 ? 'gain' : '') : '';
}

function goalDirection(current, target) {
  const c = n(current), t = n(target);
  if (!c || !t) return 'maintain';
  if (t < c - 0.4) return 'lose';
  if (t > c + 0.4) return 'gain';
  return 'maintain';
}

/**
 * The activity level the calorie target uses. "manual" (or no automatic reading yet) = the level the person chose.
 * "auto" = the level worked out from recent days (lib/dailyCoach.js): it only moves after 2 days in a row agree (and, with a 7-day reading, `autoActivity.multiplier` replaces it: see autoMultiplierOf). Identical in the server, web and mobile copies.
 */
function activityLevelOf(p) {
  const a = p && p.autoActivity;
  return p && p.activityMode === 'auto' && a && ACTIVITY_MULTIPLIER[a.targetLevel] ? a.targetLevel : (p && p.activityLevel);
}

/**
 * AUTO mode, the number that matters: the average of the last days' own activity multipliers (server: lib/dailyCoach.js nextAutoActivity,
 * refreshed once a day from steps + training). A quiet day or two moves maintenance only a little; a whole quiet week moves it a lot.
 * null in manual mode, or before there are enough days to average: the chosen level is used then. Identical in the server, web and phone copies.
 */
function autoMultiplierOf(p) {
  const a = p && p.autoActivity;
  const m = Number(a && a.multiplier);
  return p && p.activityMode === 'auto' && Number.isFinite(m) && m >= 1.2 && m <= 1.9 ? m : null;
}

// ------------------------------------------------------------------------------------------------ safety rules
// Who never gets a calorie deficit. `profile.healthFlags` holds the health answers, so the server, the web and the offline phone agree.
const MIN_BMI = 18.5;
const MEDICAL_FLAGS = ['diabetes', 'bp', 'kidney', 'thyroid', 'pcos', 'other'];
/** Conditions a doctor's approval can unlock a (gentle) cut for. Kidney and "other" conditions always stay at maintenance. */
const APPROVABLE_FLAGS = ['diabetes', 'bp', 'thyroid', 'pcos'];
const APPROVED_MAX_PACE_KG = 0.5;
const doctorApproved = (flags) => flags.includes('doctor_ok') && flags.some((f) => APPROVABLE_FLAGS.includes(f)) && !flags.some((f) => MEDICAL_FLAGS.includes(f) && !APPROVABLE_FLAGS.includes(f));
/** The lowest healthy weight for a height (BMI 18.5), to 0.1 kg. 0 when the height is unknown. */
const minHealthyKg = (heightCm) => (n(heightCm) > 0 ? Math.ceil(MIN_BMI * ((n(heightCm) / 100) ** 2) * 10 - 1e-9) / 10 : 0);
/** The optional health step in onboarding and Profile. */
const HEALTH_STEP_IDS = ['pregnant', 'breastfeeding', ...MEDICAL_FLAGS, 'doctor_ok'];
// Changing a condition withdraws the doctor's approval: it was given for the conditions ticked at the time.
const toggleHealthFlag = (list, id) => {
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  return MEDICAL_FLAGS.includes(id) ? next.filter((x) => x !== 'doctor_ok') : next;
};
/** What the person still has to choose before a plan is calculated for them. */
const missingPlanChoices = (p) => [...(['male', 'female', 'other'].includes(p && p.sex) ? [] : ['sex']), ...(p && ACTIVITY_MULTIPLIER[p.activityLevel] ? [] : ['activity'])];
/** Why this person is held at maintenance or above. Empty = no restriction. Most specific reason first. */
function safetyReasons(p) {
  if (!p) return [];
  const flags = Array.isArray(p.healthFlags) ? p.healthFlags : [];
  const out = ['pregnant', 'breastfeeding'].filter((f) => flags.includes(f));
  const age = ageNow(p);
  if (age > 0 && age < 18) out.push('under18');
  if (flags.some((f) => MEDICAL_FLAGS.includes(f)) && !doctorApproved(flags)) out.push('medical');
  const weights = [n(p.currentWeightKg), n(p.trendWeightKg)].filter((w) => w > 0);
  if (weights.length && n(p.heightCm) > 0 && Math.min(...weights) / ((n(p.heightCm) / 100) ** 2) < MIN_BMI) out.push('underweight');
  return out;
}
/** The goal weight a plan may work toward: never a loss below BMI 18.5, and no loss at all for a protected person. 0 = no goal. */
function effectiveGoalKg(p, targetKg = p && p.goals && p.goals.targetWeightKg) {
  const t = n(targetKg), w = n(p && p.currentWeightKg);
  if (!(t > 0) || !(w > 0) || t >= w) return t;
  return safetyReasons(p).length ? w : Math.max(t, Math.min(w, minHealthyKg(p.heightCm)));
}
/** Maintenance for a protected person (whole kcal, not rounded down to a 10). A low measured reading (little food logged) never lowers it below the formula. */
function protectedMaintenance(p) {
  const b = bmr({ weightKg: p.currentWeightKg, heightCm: p.heightCm, ageYears: ageNow(p), sex: p.sex });
  if (b === null) return 0;
  const mult = autoMultiplierOf(p) || ACTIVITY_MULTIPLIER[activityLevelOf(p)] || ACTIVITY_MULTIPLIER.moderate;
  const blend = blendTdee(b * mult, p.measuredTdee);
  return Math.max(blend.tdee, blend.formulaTdee);
}
const SEE = 'Please talk to a doctor or dietitian';
const SAFETY_TEXT = {
  pregnant: `You are pregnant, so your plan has no calorie cut. Maintenance may not be enough for you now. ${SEE} about how much to eat.`,
  breastfeeding: `You are breastfeeding, so your plan has no calorie cut. Maintenance may not be enough for you now. ${SEE} about how much to eat.`,
  under18: `You are still growing, so your plan has no calorie cut. These estimates are made for adults. ${SEE}, with a parent or guardian if you can.`,
  medical: `Because of your health condition, your plan has no calorie cut. ${SEE} before you change how you eat.`,
  underweight: `Your weight is in the low range for your height, so your plan has no calorie cut. ${SEE}; they can help you find what suits you.`,
  'build-review': `Your BMI has reached ${BUILD_BMI_LIMIT}, so Build mode has stopped adding extra calories. Please review your goal in Body plan.`,
  'goal-below-healthy': `Your goal is below the healthy range for your height, so your plan stops at the healthy line. ${SEE} about a goal that suits you.`,
};
/** The message Home and Plan show, or null. */
function safetyNotice(p) {
  if (!p) return null;
  const e = expectedEnergy(p);
  const code = e ? e.reason : safetyReasons(p)[0];
  return code ? { code, title: 'A gentle note', text: SAFETY_TEXT[code] } : null;
}

/**
 * The safe minimum calories. Your own number (Profile > goals.calorieFloor, 1,000-3,000) wins; otherwise 1,500 for men and 1,200 for
 * everyone else. EVERY screen and engine reads this one function, so none of them can suggest less than the floor you set.
 */
function calorieFloorOf(p) {
  const f = Number(p && p.goals && p.goals.calorieFloor);
  const floor = Number.isFinite(f) && f >= 1000 ? Math.round(f) : (p && p.sex === 'male' ? 1500 : 1200);
  return safetyReasons(p).length ? Math.max(floor, protectedMaintenance(p)) : floor; // protected: every cut path stops at maintenance
}

/**
 * The person's plan. Returns null only when we cannot calculate one (weight, height or age missing).
 *
 *   mode 'auto'   -> calorieTarget is calculated from the body + goal + pace (default)
 *   mode 'manual' -> calorieTarget is the number the person typed in Profile (goals.calorieTarget)
 *
 * baselineActivityKcal is the activity already baked into the maintenance number (the part of the
 * multiplier above "sedentary"). Only activity BEYOND it earns extra food — otherwise steps and workouts would
 * be counted twice (once in the multiplier, once as logged).
 */
function expectedEnergy(p) {
  if (!p) return null;
  const weightKg = n(p.currentWeightKg), heightCm = n(p.heightCm), age = ageNow(p);
  const b = bmr({ weightKg, heightCm, ageYears: age, sex: p.sex });
  if (b === null) return null;

  const mult = autoMultiplierOf(p) || ACTIVITY_MULTIPLIER[activityLevelOf(p)] || ACTIVITY_MULTIPLIER.moderate;
  const blend = blendTdee(b * mult, p.measuredTdee); // formula maintenance, moved toward what your body measurably burns once there is enough data
  const reasons = safetyReasons(p);
  const held = reasons.length > 0;
  const tdee = held ? Math.max(blend.tdee, blend.formulaTdee) : blend.tdee;
  const goals = p.goals || {};
  const goalKg = effectiveGoalKg(p);
  const goalRaised = !held && goalKg > n(goals.targetWeightKg) && n(goals.targetWeightKg) > 0;
  // Direction (and the fade-out near the goal) is judged on the TREND weight when the caller has one (p.trendWeightKg), else on the latest weigh-in, so one heavy / light
  // scale reading cannot flip the plan. The calories themselves still come from the latest weight.
  const dirKg = n(p.trendWeightKg) > 0 ? n(p.trendWeightKg) : weightKg;
  // Only an underweight adult may still plan a gain; pregnancy, breastfeeding, under-18 and medical flags hold at maintenance.
  const building = isBuilding(p);
  let wanted = building ? 'gain' : goalDirection(dirKg, goalKg);
  const meant = building ? '' : targetDirectionOf(p);
  if ((meant === 'lose' && wanted === 'gain') || (meant === 'gain' && wanted === 'lose')) wanted = 'maintain'; // passed the goal: hold
  const mayGain = !held || reasons.every((r) => r === 'underweight');
  const reviewDue = building && mayGain && heightCm > 0 && dirKg / ((heightCm / 100) ** 2) >= BUILD_BMI_LIMIT;
  const direction = (held && !(wanted === 'gain' && mayGain)) || reviewDue ? 'maintain' : wanted;
  if (goalRaised) reasons.push('goal-below-healthy');
  if (reviewDue) reasons.push('build-review');
  const paceAsked = Math.min(1, Math.max(0.1, n(goals.weeklyPaceKg) || (building ? BUILD_PACE_KG : 0.5)));
  // Build mode's own default is always allowed; anything faster is under the safe gain limit.
  const gainCap = building ? Math.max(BUILD_PACE_KG, maxSafeWeeklyGainKg(weightKg)) : maxSafeWeeklyGainKg(weightKg);
  // Losing: never faster than 1 % of body weight a week (the app's own safe limit), whatever pace was typed or saved.
  // Gaining: never faster than 0.5 % of body weight a week (max 0.5 kg): the old 1 kg a week meant about +1,100 kcal a day, mostly fat.
  const approvedCap = doctorApproved(Array.isArray(p.healthFlags) ? p.healthFlags : []) ? APPROVED_MAX_PACE_KG : 1;
  const deficitCap = Math.floor((tdee * MAX_DEFICIT_SHARE * 7 * 100) / KCAL_PER_KG) / 100;
  const pace = direction === 'lose' ? Math.max(0.1, Math.min(paceAsked, maxSafeWeeklyLossKg(weightKg), deficitCap, approvedCap))
    : direction === 'gain' ? Math.max(0.1, Math.min(paceAsked, gainCap)) : paceAsked;
  // Near the goal the gap fades out (full gap at 1.5 kg away, none at 0.4 kg) instead of dropping ~550 kcal overnight when a weigh-in crosses the maintain line.
  // (The coach's "taper" offer is a different thing: it asks to ease the planned PACE for the last kilos. It is optional and does not cover the cliff at the line.)
  const away = Math.abs(dirKg - goalKg);
  const ramp = direction === 'maintain' ? 0 : building ? 1 : Math.min(1, Math.max(0, (away - GOAL_EDGE_KG) / (GOAL_BAND_KG - GOAL_EDGE_KG)));
  const rawGap = (pace * KCAL_PER_KG * ramp) / 7;
  const gap = direction === 'maintain' ? 0 : building ? Math.round(rawGap / 10) * 10 : Math.round(rawGap);
  const floor = calorieFloorOf(p); // never a crash diet
  const raw = direction === 'lose' ? tdee - gap : direction === 'gain' ? tdee + gap : tdee;
  // Never below the safety floor — and when the goal is to lose, never above maintenance (the floor could otherwise push a small,
  // low-activity person into a surplus).
  const rounded = Math.round((direction === 'lose' ? Math.min(Math.max(floor, raw), tdee) : Math.max(floor, raw)) / 10) * 10;
  // A loss that a safety rule stopped: exactly maintenance (the floor must not push it into a surplus). Held people are otherwise never under maintenance.
  const stoppedLoss = (held || goalRaised) && direction === 'maintain' && goalDirection(dirKg, goals.targetWeightKg) === 'lose';
  const autoTarget = stoppedLoss ? tdee : held ? Math.max(rounded, floor) : rounded;

  const manual = goals.calorieMode === 'manual' && n(goals.calorieTarget) > 0;
  return {
    weightKg,
    bmr: Math.round(b),
    tdee,
    formulaTdee: blend.formulaTdee, measuredTdee: blend.measured, measuredWeight: blend.measuredWeight, measuredRatio: blend.measuredRatio,
    direction,
    pace,
    paceAsked,
    paceCapped: pace < paceAsked - 1e-9,
    nearGoalEasing: direction !== 'maintain' && ramp < 1,   // the gap is faded because the goal is close
    goalRamp: Math.round(ramp * 100) / 100,
    gap,
    atFloor: direction === 'lose' && raw < floor,
    reason: reasons[0] || null,
    reasons,
    autoTarget,
    mode: manual ? 'manual' : 'auto',
    // Manual mode: a protected person (or one already at the healthy line) is never taken below maintenance.
    calorieTarget: !manual ? autoTarget
      : (held || (goalRaised && direction !== 'lose')) && n(goals.calorieTarget) < tdee ? tdee
        : Math.round(n(goals.calorieTarget)),
    baselineActivityKcal: Math.max(0, tdee - Math.round(b * SEDENTARY)),
  };
}

/** The calorie target to show anywhere. Always a number: plan -> saved goal -> 1800. */
function dailyTarget(p) {
  const e = expectedEnergy(p);
  if (e) return e.calorieTarget;
  return Math.round(n(p?.goals?.calorieTarget)) || DEFAULT_TARGET;
}

/** Share of the activity ABOVE the plan's baseline that is added to the day's food budget (wearables and step formulas over-count by 15-40%). */
const EXERCISE_CREDIT = 0.7;

/** The walking a sedentary day already holds: the first 3,000 steps are inside maintenance and earn nothing. */
const SEDENTARY_STEPS = 3000;

/**
 * Steps are NEVER taken off. Your step count is movement that happens on top of whatever a workout's own number holds, so the day's burn is
 * workout kcal + step kcal, in full. (v82-v85 deducted up to MET 2 x minutes of any workout saved without logged sets from the steps, which showed up
 * as "steps - N already in the workout" and shrank the activity number. Removed: it lowered the burn for walking that was real.)
 * Kept as a function that always answers 0 so every caller, the server summary and the old imports keep working.
 */
function stepOverlapKcal(_stepKcal, _overlapMinutes, _weightKg) {
  return 0;
}

/** The minutes that may overlap with steps, from any day summary: `overlapMinutes` (clock-based workouts only) when the server sent it, else the total minutes (older server: the old, more cautious rule). */
function overlapMinutesOf(s) {
  const o = s && s.overlapMinutes;
  if (o !== undefined && o !== null && Number.isFinite(Number(o))) return Math.max(0, Number(o));
  const t = s && (s.totalMinutes !== undefined && s.totalMinutes !== null ? s.totalMinutes : s.exerciseMinutes);
  return Math.max(0, n(t));
}

/**
 * Where today stands. `workout` and `steps` are calories burned (kcal) by logged exercise and by step count. `workoutMinutes` = kept for older callers: it no longer changes anything.
 *   Steps are counted in full next to the workout (see stepOverlapKcal).
 *   counted    = the part of `burned` the target already assumes: the level's allowance, or the first 3,000 steps if that is more
 *   bonus      = activity beyond `counted` (never negative)
 *   budget     = target + bonus
 *   remaining  = budget - eaten (negative = over)
 *   net        = (maintenance + bonus) - eaten (positive = deficit, negative = surplus)
 */
function dayBalance(p, { eaten = 0, workout = 0, steps = 0, extra = 0, workoutMinutes = 0 } = {}) {
  const e = expectedEnergy(p);
  const target = e ? e.calorieTarget : dailyTarget(p);
  const stepKcal = Math.max(0, n(steps));
  const overlap = stepOverlapKcal(stepKcal, workoutMinutes, p && p.currentWeightKg);   // steps taken during a logged workout are already in the workout's number
  const burned = Math.max(0, n(workout)) + stepKcal - overlap;
  const eat = Math.max(0, n(eaten));
  const baseline = e ? e.baselineActivityKcal : burned; // unknown body -> don't award anything we can't justify
  const walking = e ? Math.min(stepKcal, stepCalories(SEDENTARY_STEPS, p.currentWeightKg) || 0) : 0;
  const included = Math.max(baseline, walking);   // the larger of the two, never both: an active level's allowance already covers that walking
  const bonus = e ? Math.max(0, Math.round((burned - included) * EXERCISE_CREDIT)) : 0;     // wearables and step formulas over-count, so only part of the extra activity is given back as food
  const room = Math.max(0, Math.round(n(extra))); // festival / trip / diet-break room for this day (server). Widens the budget, burns nothing, so `net` ignores it.
  const budget = target + bonus + room;
  const net = e ? e.tdee + bonus - eat : null;
  return {
    target, burned, counted: Math.min(burned, included), bonus, extra: room, budget, eaten: eat, stepOverlap: overlap,
    remaining: budget - eat,
    net,
    isDeficit: net === null ? null : net >= 0,
    fatKg: net === null ? null : Math.abs(net) / KCAL_PER_KG,
    baselineActivityKcal: e ? e.baselineActivityKcal : null,
    hasPlan: !!e,
  };
}

/** Calories from a step count. There is NO default body weight: without a real weight the answer is null ("not known yet": screens show a calculating state, sums use n(...) = 0). Zero steps is 0 whatever the weight. */
const stepCalories = (steps, weightKg) => {
  const st = Math.max(0, n(steps));
  if (!(st > 0)) return 0;
  const w = n(weightKg);
  if (!(w > 0)) return null;
  return Math.round(st * w * KCAL_PER_STEP_PER_KG);
};
const stepDistanceKm = (steps) => Math.round((Math.max(0, n(steps)) * 0.762) / 10) / 100;

/** ~35 ml per kg, plus ~15 ml for every minute of exercise (pass today's logged or planned minutes), rounded to 50 ml, kept between 1.5 L and 5 L. */
function waterTargetMl(weightKg, exerciseMinutes = 0) {
  const w = n(weightKg);
  if (!(w > 0)) return null;
  return Math.min(5000, Math.max(1500, Math.round((w * 35 + 15 * Math.min(180, Math.max(0, n(exerciseMinutes)))) / 50) * 50));
}

/**
 * What each body goal asks of the macros (protein g per kg of body weight, fat share of calories). Chosen in the app (Profile > Body goal).
 *   lean      lean and toned          athletic  athletic, V-shape          muscular  strong and muscular          balanced  healthy, soft-fit
 * No body goal chosen = the old defaults (1.6 g/kg protein, 27 % fat). Fat is never under 0.6 g/kg.
 */
const BODY_TYPES = {
  lean: { protein: 1.8, fat: 0.27 },
  athletic: { protein: 2.0, fat: 0.25 },
  muscular: { protein: 2.2, fat: 0.25 },
  balanced: { protein: 1.6, fat: 0.30 },
};
const bodyRule = (bodyType) => BODY_TYPES[bodyType] || null;

/** Diets that eat no meat, fish or egg (Food Preferences ids, copied to profile.dietPref). Their automatic protein is capped lower. */
const VEGETARIAN_DIETS = ['veg', 'vegan', 'jain', 'sattvic'];
const VEG_PROTEIN_PER_KG = 1.6;
const VEG_PROTEIN_SHARE = 0.30;

/**
 * The body weight protein and the fat floor are counted on. Usually your current weight. When you are losing and carry a lot more than the goal
 * weight (current above goal by 15 %+), protein by full body weight over-shoots, so a quarter of the excess is counted on top of the goal weight
 * (the usual "adjusted body weight"). Never below the goal weight.
 */
function proteinBasisKg(weightKg, goalKg, direction) {
  const w = n(weightKg), g = n(goalKg);
  if (direction === 'lose' && g > 0 && w > g * 1.15) return Math.round((g + 0.25 * (w - g)) * 10) / 10;
  return w;
}

/**
 * Macro targets that add up to the calorie target: protein by body weight (or the saved goal), fat by body goal but never under 0.6 g/kg,
 * carbs the rest, fibre 14 g per 1,000 kcal but never under the daily floor.
 * opts.goalKg (goal weight), opts.sex and opts.vegetarian are optional.
 */
function macroTargets(calorieTarget, weightKg, direction, proteinOverride, bodyType, opts = {}) {
  // Protein: the person's own number if set, otherwise by body goal (default 1.6 g/kg, 2.0 when gaining), capped at 35 % of calories,
  // the top of the accepted macronutrient range, so a large body on a modest budget doesn't get an extreme target.
  const rule = bodyRule(bodyType);
  const perKg = direction === 'gain' ? Math.max(2, rule ? rule.protein : 0) : (rule ? rule.protein : 1.6);
  const basis = proteinBasisKg(weightKg, opts && opts.goalKg, direction);
  const usual = Math.round(Math.min(basis * perKg, (calorieTarget * 0.35) / 4));
  // Vegetarian: never above 1.6 g/kg or 30 % of calories (rounded down, so the cap holds). A number the person typed is never touched.
  const auto = opts && opts.vegetarian ? Math.min(usual, Math.floor(Math.min(basis * VEG_PROTEIN_PER_KG, (calorieTarget * VEG_PROTEIN_SHARE) / 4))) : usual;
  const protein = Math.round(n(proteinOverride)) || auto;
  // The fat floor follows the same reference weight as protein (the goal-leaning basis), not a heavy current weight: 0.6 g/kg of 150 kg is 90 g = 810 kcal, which on a 1,400 kcal
  // plan left about 25 g of carbs and a carb range that was red every single day.
  const fatFloor = Math.round(basis * FAT_MIN_G_PER_KG);
  let fatG = Math.max(Math.round((calorieTarget * (rule ? rule.fat : 0.27)) / 9), fatFloor);
  let proteinG = protein;
  let carbs = Math.max(0, Math.round((calorieTarget - proteinG * 4 - fatG * 9) / 4));
  // Deliberate handling of a small budget: carbs should be at least 30 % of calories (up to the 130 g RDA). If they are not, first ease protein toward 1.2 g/kg
  // (only when the person did not set their own protein), then fat toward 20 % of calories (never under the floor). Whatever is still short is real: the range card says so (belowRda).
  const carbWant = Math.min(130, Math.round((calorieTarget * 0.30) / 4));
  if (carbs < carbWant) {
    if (!n(proteinOverride)) {
      const pMin = Math.min(proteinG, Math.round(basis * 1.2));
      const take = Math.min(proteinG - pMin, Math.ceil(((carbWant - carbs) * 4) / 4));   // grams of protein = grams of carbs (both 4 kcal/g)
      proteinG -= take; carbs += take;
    }
    if (carbs < carbWant) {
      const fMin = Math.max(fatFloor, Math.round((calorieTarget * 0.20) / 9));
      const takeF = Math.min(Math.max(0, fatG - fMin), Math.ceil(((carbWant - carbs) * 4) / 9));
      fatG -= takeF; carbs += Math.round((takeF * 9) / 4);
    }
  }
  const fat = fatG;
  const fibreFloor = FIBRE_FLOOR_G[opts && opts.sex] || FIBRE_FLOOR_G.other;
  return { protein: proteinG, fat, carbs, fiber: Math.max(Math.round((calorieTarget / 1000) * 14), fibreFloor) };
}

/**
 * Healthy minimum and maximum per day for each macro, so you aim for a RANGE instead of one number. The goal (from macroTargets)
 * always sits inside it.
 *   protein  1.2 g/kg minimum while losing or gaining (1.0 maintaining; the 0.8 g/kg RDA is a bare floor, not an aim for active people),
 *            up to 2.0 g/kg (2.2 when gaining), never above 35 % of calories and never below 10 % (the accepted macronutrient range).
 *   fat      20-35 % of calories (accepted range), never under 0.6 g/kg.
 *   carbs    at least 130 g (the RDA that covers the brain) and 35 % of calories, up to 65 % (the usual range is 45-65 %; the lower
 *            floor leaves room for the higher protein used when cutting).
 *   fibre    14 g per 1,000 kcal or the daily floor (30 g men, 25 g women), whichever is higher (goal = minimum), up to about 50 g,
 *            beyond which gut discomfort becomes common.
 */
function macroRanges(calorieTarget, weightKg, direction, proteinOverride, bodyType, opts = {}) {
  const kcal = n(calorieTarget), w = n(weightKg);
  const goal = macroTargets(kcal, w, direction, proteinOverride, bodyType, opts);
  const basis = proteinBasisKg(w, opts && opts.goalKg, direction);
  const pMin = Math.max(Math.round(basis * (direction === 'maintain' ? 1.0 : 1.2)), Math.round((kcal * 0.10) / 4));
  const pMax = Math.max(pMin, Math.min(Math.round(basis * (direction === 'gain' ? 2.2 : Math.max(2.0, bodyRule(bodyType)?.protein || 0))), Math.round((kcal * 0.35) / 4)));
  const span = (min, max, g) => ({ min: Math.min(min, g), max: Math.max(max, g), goal: g });
  return {
    protein: span(pMin, pMax, goal.protein),
    fat: span(Math.max(Math.round((kcal * 0.20) / 9), Math.round(basis * FAT_MIN_G_PER_KG)), Math.round((kcal * 0.35) / 9), goal.fat),
    carbs: carbRange(kcal, goal.carbs),
    fiber: span(goal.fiber, Math.max(50, goal.fiber), goal.fiber),
  };
}

/**
 * Carb range. Normally at least 130 g (the RDA that covers the brain) and 35 % of calories, up to 65 %. On a small budget that minimum cannot fit next to the protein and fat
 * floors, so the range starts 15 % below the plan's own carb goal (never under 50 g) and says so (belowRda): eating the plan is then "ok" instead of permanently "low".
 */
function carbRange(kcal, goalCarbs) {
  const baseMin = Math.max(130, Math.round((kcal * 0.35) / 4)), max = Math.round((kcal * 0.65) / 4);
  if (goalCarbs >= baseMin) return { min: baseMin, max: Math.max(max, goalCarbs), goal: goalCarbs };
  return { min: Math.min(goalCarbs, Math.max(50, Math.round(goalCarbs * 0.85))), max: Math.max(max, goalCarbs), goal: goalCarbs, belowRda: true };
}

/** 'low' | 'ok' | 'high' for a value against a { min, max } range. */
function rangeStatus(value, range) {
  const v = n(value);
  return v < range.min ? 'low' : v > range.max ? 'high' : 'ok';
}

/**
 * Soft ceilings (not goals): sodium 2,000 mg/day (WHO) and sugar at 10 % of calories (WHO guideline for FREE sugars;
 * logged sugar also includes the natural sugar in fruit and milk, so treat the sugar figure as a guide, not a rule).
 */
function limitTargets(calorieTarget) {
  return { sodiumMg: 2000, sugar: Math.round((n(calorieTarget) * 0.1) / 4) };
}

/**
 * Do a food's calories agree with its own macros (protein 4, carbs 4, fat 9 kcal per g)? Label rounding and fibre explain a few percent,
 * so only a gap of 15 %+ (and 40 kcal+) counts. Needs at least two macros to judge: calories with no macros is "unknown", not wrong.
 * ONE rule for the server, the web and the phone, so the day's calories and the day's macros can be trusted to describe the same food.
 */
function kcalFromMacros(protein, carbs, fat) { return Math.round(4 * Math.max(0, n(protein)) + 4 * Math.max(0, n(carbs)) + 9 * Math.max(0, n(fat))); }
function macroMismatch(food) {
  const f = food || {};
  const kcal = n(f.calories), known = [f.protein, f.carbs ?? f.carbohydrates, f.fat].filter((x) => n(x) > 0).length;
  if (!(kcal > 30) || known < 2) return { mismatch: false, kcal, macroKcal: null, gap: 0, pct: 0 };
  const macroKcal = kcalFromMacros(f.protein, f.carbs ?? f.carbohydrates, f.fat);
  const gap = macroKcal - kcal;
  return { mismatch: Math.abs(gap) >= 40 && Math.abs(gap) / kcal > 0.15, kcal, macroKcal, gap, pct: Math.round((gap / kcal) * 100) };
}

/** The fade never quite reaches the maintain line, so the goal counts as reached 0.1 kg (one step on a scale) before it. */
const ARRIVE_KG = GOAL_EDGE_KG + 0.1;
/**
 * Weeks to cover `awayKg`: full pace down to GOAL_BAND_KG, then the pace shrinks with the distance left (the same ramp as expectedEnergy),
 * so that stretch takes (band - edge) / pace x ln(distance ratio) rather than distance / pace.
 */
function weeksAtPace(awayKg, pace) {
  const full = Math.max(0, awayKg - GOAL_BAND_KG);
  const near = Math.min(awayKg, GOAL_BAND_KG);
  const faded = near > ARRIVE_KG ? (GOAL_BAND_KG - GOAL_EDGE_KG) * Math.log((near - GOAL_EDGE_KG) / (ARRIVE_KG - GOAL_EDGE_KG)) : 0;
  return Math.max(1, Math.ceil((full + faded) / pace - 1e-9));
}

/** Weeks to reach the goal weight at the chosen pace, near-goal fade included (null when there's nothing to lose or gain). */
function weeksToGoal(currentKg, targetKg, pace = 0.5) {
  const c = n(currentKg), t = n(targetKg);
  if (!c || !t || !(pace > 0)) return null;
  const diff = Math.abs(c - t);
  return diff < GOAL_EDGE_KG ? null : weeksAtPace(diff, pace);
}

/** Weeks from `currentKg` to `targetKg` at a pace, with the near-goal slowdown. Every screen and forecast uses this. */
function weeksFor(currentKg, targetKg, pace = 0.5) {
  const w = weeksToGoal(currentKg, targetKg, pace);
  if (w !== null) return w;
  const diff = Math.abs(n(currentKg) - n(targetKg));
  return diff > 0.05 && pace > 0 ? Math.max(1, Math.ceil(diff / pace - 1e-9)) : 0;
}
/** Expected weight after `weeks`, on the same curve as weeksFor. */
function weightAfterWeeks(currentKg, targetKg, pace, weeks) {
  const c = n(currentKg), t = n(targetKg), away = Math.abs(c - t);
  const full = Math.max(0, away - GOAL_BAND_KG), covered = pace * weeks;
  let left = away - covered;
  if (covered > full) {
    const near = Math.min(away, GOAL_BAND_KG);
    left = near <= GOAL_EDGE_KG ? near : GOAL_EDGE_KG + (near - GOAL_EDGE_KG) * Math.exp(-(pace * (weeks - full / pace)) / (GOAL_BAND_KG - GOAL_EDGE_KG));
  }
  return c > t ? t + left : t - left;
}
/** The pace the plan will really use (after the safety caps); `fallback` when there is no plan to judge. */
function paceOf(p, fallback) {
  const e = expectedEnergy(p);
  return e && e.direction !== 'maintain' ? e.pace : fallback;
}

/**
 * Calories burned BY the exercise, from its MET value: (MET - 1) x 3.5 x kg / 200 per minute.
 * A MET value counts everything the body spends, and 1 MET of that is what it spends lying still. That resting part is
 * already inside your daily maintenance, so counting it again inside a workout would earn food you did not burn.
 * (The step calories use the same idea: only the cost of moving.) The ONE burn formula: the server, the web and the phone all use it.
 */
const REST_MET = 1;
const estimateBurn = (met, weightKg, minutes) => (Math.max(0, Number(met) - REST_MET) * 3.5 * weightKg) / 200 * minutes;

/** MET for a planned session by its type (Compendium-style, for the whole session including rests). 'active' is the phone's name for recovery. */
const SESSION_MET = { strength: 5, conditioning: 6, recovery: 3.5, rest: 2.5 };
const sessionMet = (kind) => SESSION_MET[kind === 'active' ? 'recovery' : kind] || SESSION_MET.strength;

/** Old name kept so existing imports keep working; it now uses the shared plan (pace, manual target, activity already counted). */
function calorieBalance(energy, eaten, burned) {
  const bonus = Math.max(0, Math.round((burned - energy.baselineActivityKcal) * EXERCISE_CREDIT));
  const budget = energy.calorieTarget + bonus;
  const net = energy.tdee + bonus - eaten;
  return { budget, bonus, remaining: budget - eaten, net, isDeficit: net >= 0, fatKg: Math.abs(net) / KCAL_PER_KG };
}

/** Body goals: the label shown everywhere. Ratios live in BODY_TYPES. */
const BODY_LABELS = { lean: 'Lean & toned', athletic: 'Athletic, V-shape', muscular: 'Strong & muscular', balanced: 'Healthy, soft-fit' };

/**
 * EVERY target a screen needs, worked out in one place from the saved profile (body, goal weight, pace, body goal, your own overrides).
 * Home, My Plan, Profile, Progress, rings, widgets, emails and the coach must call this and nothing else, so a change of body goal
 * shows up everywhere at once. Never returns null: with no profile it answers like an empty one (1800 kcal split into macros).
 *   ready          false when weight, height or age is missing (calories then come from the saved number, macros from the calories)
 *   proteinSource  'custom' when the person typed their own protein, otherwise 'auto' (follows weight and body goal)
 */
function resolveTargets(profile, opts = {}) {
  const p = profile || {}; // still loading / signed out: behave like an empty profile (saved-calorie split), never null
  const g = p.goals || {};
  const e = expectedEnergy(p);
  const bodyType = BODY_TYPES[g.bodyType] ? g.bodyType : '';
  const calories = e ? e.calorieTarget : dailyTarget(p);
  const kg = e ? e.weightKg : n(p.currentWeightKg);
  const direction = e ? e.direction : 'maintain';
  const custom = n(g.proteinTarget) > 0;
  // Known weight: protein by body weight and body goal. Unknown weight: 25 % of the saved calories (never a made-up fixed number).
  const protein = kg > 0 ? g.proteinTarget : (custom ? g.proteinTarget : Math.round((calories * 0.25) / 4));
  const mo = { goalKg: effectiveGoalKg(p) || null, sex: p.sex, vegetarian: VEGETARIAN_DIETS.includes(p.dietPref) };
  const baseMacros = macroTargets(calories, kg, direction, protein, bodyType, mo);
  // TODAY's targets: when a day's real budget (target + credited activity + event room) is bigger than the base target, macros, ranges and limits
  // are sized to it, so the Macros card, Home gauges, quests and the server all judge the day by the same number. The protein GOAL stays the plan's.
  const budget = n(opts && opts.budget);
  const sized = !!e && budget > calories;
  const sizeCal = sized ? budget : calories;
  const macros = sized ? macroTargets(sizeCal, kg, direction, baseMacros.protein, bodyType, mo) : baseMacros;
  const ranges = macroRanges(sizeCal, kg, direction, sized ? baseMacros.protein : protein, bodyType, mo);
  return {
    ready: !!e, energy: e, direction, bodyType, bodyLabel: BODY_LABELS[bodyType] || '',
    calories, calorieMode: e ? e.mode : (g.calorieMode === 'manual' ? 'manual' : 'auto'),
    macros, ranges, limits: limitTargets(sizeCal), budget: sized ? budget : calories, baseMacros,
    // Which calorie number the macros above are sized to, in words every screen can show (Home sizes to today's budget, My Plan to the base).
    macroBasis: sized ? 'today' : 'plan', macroBasisKcal: sizeCal, macroBasisNote: sized ? `Sized to today's ${Math.round(budget)} kcal budget (plan ${Math.round(calories)} kcal + earned activity). Protein stays at the plan's goal.` : `Sized to the plan's ${Math.round(calories)} kcal. Earned activity raises carbs and fat on the day.`,
    proteinSource: custom ? 'custom' : 'auto',
    waterMl: waterTargetMl(kg, opts && opts.exerciseMinutes) ?? (n(g.waterTargetMl) || 3000),
    steps: n(g.stepsTarget) || 10000,
    exerciseMinutes: n(g.exerciseMinutesTarget) || 30,
    goalWeightKg: n(g.targetWeightKg) || null, paceKgPerWeek: e ? e.pace : null,
    weeksToGoal: weeksToGoal(kg, effectiveGoalKg(p), e ? e.pace : 0.5),
  };
}

/** The protein range if the day's calories were `budget` (a training day's bigger budget lifts the 35%-of-calories cap). Same inputs as resolveTargets. */
function proteinRangeAt(profile, budget) {
  const p = profile || {}, g = p.goals || {}, e = expectedEnergy(p);
  const bodyType = BODY_TYPES[g.bodyType] ? g.bodyType : '';
  const kg = e ? e.weightKg : n(p.currentWeightKg);
  const direction = e ? e.direction : 'maintain';
  if (!(kg > 0) || !(budget > 0)) return null;
  const mo = { goalKg: effectiveGoalKg(p) || null, sex: p.sex, vegetarian: VEGETARIAN_DIETS.includes(p.dietPref) };
  const goal = macroTargets(e ? e.calorieTarget : dailyTarget(p), kg, direction, g.proteinTarget, bodyType, mo).protein; // the goal itself stays the plan's
  return macroRanges(budget, kg, direction, goal, bodyType, mo).protein;
}

/**
 * Progress toward the goal weight. ONE definition for the Home card, the Progress tab, the journey and the plan page:
 *   start   = the weight the plan started from (profile.plan.startKg), else your first weigh-in
 *   current = the smoothed trend weight, else the latest weigh-in
 * Works for losing and gaining; `weeksLeft` uses the chosen pace.
 */
function weightProgress({ startKg, currentKg, targetKg, paceKgPerWeek = 0.5 } = {}) {
  const s = n(startKg), c = n(currentKg) || s, t = n(targetKg);
  if (!(s > 0) || !(t > 0) || Math.abs(s - t) < 0.2) return null;
  const direction = t < s ? 'lose' : 'gain';
  const total = Math.abs(s - t);
  const moved = direction === 'lose' ? s - c : c - s;
  const done = Math.max(0, Math.min(total, moved));
  const remaining = Math.max(0, total - done);
  const pace = n(paceKgPerWeek) > 0 ? n(paceKgPerWeek) : 0.5;
  const overshoot = direction === 'lose' ? c < t - 0.05 : c > t + 0.05;
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    direction, startKg: r1(s), currentKg: r1(c), targetKg: r1(t), totalKg: r1(total), doneKg: r1(done), remainingKg: r1(remaining),
    pct: Math.max(0, Math.min(100, Math.round((done / total) * 100))),
    weeksLeft: remaining > 0.05 ? weeksAtPace(remaining, pace) : 0, reached: remaining <= 0.05 || overshoot,
    exact: { totalKg: total, doneKg: done, remainingKg: remaining },
  };
}

// ------------------------------------------------------------------------------------------------ one workout calorie model
// sessionKcal() is the ONE number for "what did this workout burn". The server, the website and the phone all call it (this file is copied to each),
// so a workout shows the same kcal everywhere. It is an ESTIMATE; lifting burns far less than the flat "MET x wall-clock minutes" guess that
// counted every rest, setup and idle minute at full effort.
//   kcal = sum over DONE sets of  work + rest, counted SEPARATELY (setKcalOf):
//            work = the seconds you are actually lifting (~3 s a rep) at the exercise's working MET (metFor)
//            rest = the rest after the set (60 s unless the plan says otherwise) at REST_SET_MET (2: standing, breathing hard, still recovering)
//          Resting is NOT counted at lifting intensity. Averaged over a normal set (10 reps, 60 s rest) a compound lift comes to ~3.3 MET, which is the
//          Compendium of Physical Activities figure for a whole resistance-training session (3.5 MET, rests included).
//        + warm-up / cool-down items that were done (their dose and MET)
//        + (counted minutes - modelled minutes - kit minutes, never below 0) at a light MET 2   walking between machines, setup, extra rest
// REST_MET (1) is still taken off everywhere: resting energy is already in maintenance.
const REST_SEC = 60, TEMPO_SEC = 3;       // rest after a set, seconds a rep takes
const REST_SET_MET = 2;                   // between sets: not lifting, but above lying still (breathing and heart rate recovering)
const LEFTOVER_MET = 2;                   // the minutes the model does not cover (between machines, setup, long rests)
const PACE_MIN = 2, PACE_MAX = 30, INCLINE_MAX = 40;
const ISOLATION = /curl|extension|raise|fly|kickback|pushdown|shrug|crunch|twist|wrist|calf|abduction|adduction|pullover|face pull|pec deck|rear delt|woodchopper|pallof|toe touch|hydrant|donkey|svend|superman|bird dog|dead bug/i;
/** MET (energy intensity) for an exercise, by what it is. Compendium-style values, rounded. Same rules as the Gym log. */
function metFor(cat, name, unit) {
  const c = String(cat || '').toLowerCase(), nm = String(name || '').toLowerCase();
  if (c === 'cardio' || unit === 'min') {
    if (/burpee|sprint|hiit|battle|boxing|bag|assault|jump rope|sled/.test(nm)) return 9;
    if (/run/.test(nm)) return 9;
    if (/stair/.test(nm)) return 8;
    if (/rowing|swim|stationary bike|bike|cycling/.test(nm)) return /outdoor/.test(nm) ? 7.5 : 7;
    if (/incline.*walk/.test(nm)) return 5;
    if (/walk/.test(nm)) return 3.8;
    if (/elliptical/.test(nm)) return 5;
    if (/high knees/.test(nm)) return 8;
    if (/yoga/.test(nm)) return 2.5;
    if (/stretch/.test(nm)) return 2.3;
    return 6;
  }
  if (unit === 'sec') return /carry/.test(nm) ? 6 : 4; // holds: planks, wall sits, carries (working MET: the rest after each set is counted separately)
  if (/swing|thruster|clean|snatch|slam|wall ball|get-up|burpee|jump|box jump/.test(nm)) return 7;
  if (ISOLATION.test(nm) || c === 'core') return 4.5;
  return 6; // compound lifts: squat, deadlift, presses, rows, pull-ups, dips (the MET while LIFTING; rest between sets is REST_SET_MET)
}
const cleanIncline = (g) => { const v = Number(g); return Number.isFinite(v) && v > 0 ? Math.min(INCLINE_MAX, Math.round(v * 10) / 10) : 0; };
/** MET from a treadmill pace (min per km) and incline: ACSM walking / running equations, blended between 6 and 8 km/h. */
function metForPace(pace, incline = 0) {
  const v = 60 / pace, m = (v * 1000) / 60;
  const g = cleanIncline(incline) / 100;
  const walk = 1 + (0.1 * m + 1.8 * m * g) / 3.5, run = 1 + (0.2 * m + 0.9 * m * g) / 3.5;
  if (v <= 6) return walk;
  if (v >= 8) return run;
  return walk + ((run - walk) * (v - 6)) / 2;
}
/** MET for one set: from the pace when a minute-timed set has one, otherwise from what the exercise is. `e` = { cat, name, unit }, `s` = { pace, incline }. */
const setMet = (e, s) => (e.unit === 'min' && s && s.pace && s.pace >= PACE_MIN ? metForPace(s.pace, s.incline) : metFor(e.cat, e.name, e.unit));
const restSecOf = (s) => { const r = Number(s && s.restSec); return Number.isFinite(r) && r >= 0 ? Math.min(r, 600) : REST_SEC; };
/** Minutes of actual work in one set: the minutes for cardio, the seconds for holds, reps x 3 s for lifts. No rest. */
function setWorkMinutes(unit, s) {
  const r = Math.max(0, Number(s && s.reps) || 0);
  if (unit === 'min') return r;
  if (unit === 'sec') return r / 60;
  return (r * TEMPO_SEC) / 60;
}
/** Minutes one set takes, rest included (the clock time): work, plus the rest after it (60 s unless `s.restSec` says otherwise; cardio has none). */
function setMinutes(unit, s) {
  return setWorkMinutes(unit, s) + (unit === 'min' ? 0 : restSecOf(s) / 60);
}
/** Calories of one set: the work at the exercise's MET plus the rest at REST_SET_MET (each net of resting energy, see estimateBurn). `e` = { cat, name, unit }. */
function setKcalOf(e, s, kg) {
  const unit = e.unit === 'min' || e.unit === 'sec' ? e.unit : 'reps';
  const rest = unit === 'min' ? 0 : restSecOf(s) / 60;
  return estimateBurn(setMet({ cat: e.cat, name: e.name, unit }, s), kg, setWorkMinutes(unit, s)) + estimateBurn(REST_SET_MET, kg, rest);
}
/** "3 min" -> 3, "30 sec" -> 0.5, "10 reps" -> 0.5 (about 3 s a rep), "10 / side" or "30 sec / side" doubles it. Unreadable text counts as 1 minute. */
function doseMinutes(dose) {
  const t = String(dose == null ? '' : dose).toLowerCase();
  const m = t.match(/(\d+(?:\.\d+)?)\s*(min|m\b|sec|s\b|reps?|x)?/);
  if (!m) return 1;
  const v = parseFloat(m[1]);
  const u = m[2] || 'reps';
  let min = /^m/.test(u) ? v : /^s/.test(u) ? v / 60 : (v * 3) / 60;
  if (/side|each|leg|arm/.test(t)) min *= 2;
  return Math.max(0.1, Math.round(min * 100) / 100);
}
/** A warm-up / cool-down item: { dose, met? } (a move you typed yourself counts as light activity, MET 3). Minutes and kcal, not rounded. */
const kitItemMinutes = (item) => (item && Number(item.minutes) > 0 ? Number(item.minutes) : doseMinutes(item && item.dose));
const kitItemKcal = (item, weightKg) => estimateBurn(item && Number.isFinite(Number(item.met)) ? Number(item.met) : 3, weightKg, kitItemMinutes(item));
/**
 * The pieces of a workout's calories. `sets` = the DONE sets: { cat, name, unit ('reps' | 'sec' | 'min'), reps, pace?, incline? }.
 * `warm` / `cool` = only the items actually done: { dose, met? }. `countedMinutes` = the workout's counted time (idle tail already trimmed).
 * Returns null when the body weight is not a real number: there is no silent default weight, the caller waits for the profile or uses the last known weight.
 */
function sessionKcalParts({ sets = [], kg, countedMinutes = 0, warm = [], cool = [] } = {}) {
  const w = Number(kg);
  if (!(w > 0) || !Number.isFinite(w)) return null;
  let setsKcal = 0, modelledMin = 0;
  for (const s of Array.isArray(sets) ? sets : []) {
    if (!(Number(s && s.reps) > 0)) continue;
    const unit = s.unit === 'min' || s.unit === 'sec' ? s.unit : 'reps';
    const min = setMinutes(unit, s);
    setsKcal += setKcalOf({ cat: s.cat, name: s.name, unit }, s, w);
    modelledMin += min;
  }
  const kit = [...(Array.isArray(warm) ? warm : []), ...(Array.isArray(cool) ? cool : [])];
  const kitMin = kit.reduce((t, x) => t + kitItemMinutes(x), 0);
  const kitKcal = kit.reduce((t, x) => t + kitItemKcal(x, w), 0);
  // the clock is NOT used when sets were logged: a phone left in the locker, a long chat between sets or a forgotten Finish must not change the calories. Only a session with no sets at all falls back to its minutes.
  // Because of that, a logged-set workout holds no walking between machines, and the steps taken during it are counted in full (see stepOverlapKcal: they are not deducted).
  const leftoverMin = setsKcal > 0 || kit.length ? 0 : Math.max(0, n(countedMinutes) - modelledMin - kitMin);
  const leftoverKcal = leftoverMin * estimateBurn(LEFTOVER_MET, w, 1);
  const total = Math.max(0, Math.round(setsKcal + kitKcal + leftoverKcal));
  const r1 = (v) => Math.round(v * 10) / 10;
  return { kg: w, total, setsKcal: r1(setsKcal), kitKcal: r1(kitKcal), leftoverKcal: r1(leftoverKcal), modelledMin: r1(modelledMin), kitMin: r1(kitMin), leftoverMin: r1(leftoverMin) };
}
/** Whole-number kcal for a workout, or null when the body weight is unknown (see sessionKcalParts). */
function sessionKcal(input) { const p = sessionKcalParts(input); return p ? p.total : null; }

// ------------------------------------------------------------------------------------------------ one estimate for a PLANNED day (minutes and kcal come from the same numbers)
// Same per-set model as sessionKcal (set by set, with its rest), plus the warm-up and cool-down items of the day. Used by the web plan builder, the phone's
// Plan / Today / day overview, and the server, so a planned day shows the same minutes and kcal everywhere.
// Warm-up / cool-down moves from the plan kit, by id: their intensity (MET). A move that is not in the table (one you typed yourself) counts as light activity, MET 3.
const KIT_MET = { 'wu-walk': 3.8, 'wu-bike': 4, 'wu-arm-circles': 2.8, 'wu-shoulder-rolls': 2.5, 'wu-scap-pushup': 3, 'wu-band-pullapart': 3, 'wu-cat-cow': 2.5, 'wu-thoracic': 2.5, 'wu-hip-circles': 2.8, 'wu-leg-swings': 3, 'wu-bw-squat': 3.5, 'wu-glute-bridge': 3, 'wu-lunge': 3.8, 'wu-ankle-rocks': 2.5, 'wu-inchworm': 3.5, 'wu-marching': 3.8, 'cd-chest': 2.3, 'cd-shoulder': 2.3, 'cd-triceps': 2.3, 'cd-biceps': 2.3, 'cd-lat': 2.3, 'cd-quad': 2.3, 'cd-ham': 2.3, 'cd-glute': 2.3, 'cd-calf': 2.3, 'cd-hipflexor': 2.3, 'cd-childs': 2, 'cd-walk': 3, 'cd-breath': 1.5 };
const kitMetOf = (id) => (Object.prototype.hasOwnProperty.call(KIT_MET, id) ? KIT_MET[id] : 3);
/** Middle of a rep range: "8-12" -> 10, "30" -> 30, 12 -> 12. */
function repsMid(raw) {
  const m = String(raw == null ? '' : raw).match(/(\d{1,3})\s*(?:[-\u2013]\s*(\d{1,3}))?/);
  if (!m) return 10;
  const lo = parseInt(m[1], 10), hi = m[2] ? parseInt(m[2], 10) : lo;
  return Math.max(1, Math.round((lo + hi) / 2));
}
const kitMetFor = (x) => (x && Number.isFinite(Number(x.met)) ? Number(x.met) : kitMetOf(x && x.id));
/**
 * `main` = [{ cat, name, unit ('reps' | 'sec' | 'min'), sets, reps }], `warm` / `cool` = [{ id?, dose, met? }], `kg` = body weight.
 * The minutes never need a weight. kcal values are null until the body weight is a real number (the screens show "calculating", never a 70 kg number).
 */
function plannedDayEstimate({ main = [], warm = [], cool = [], kg = undefined } = {}) {
  const w = Number(kg), hasKg = Number.isFinite(w) && w > 0;
  let mainMin = 0, mainK = 0;
  for (const it of Array.isArray(main) ? main : []) {
    if (!it) continue;
    const unit = it.unit === 'min' || it.unit === 'sec' ? it.unit : 'reps';
    const sets = Math.max(1, Math.round(Number(it.sets)) || 3), reps = repsMid(it.reps);
    const set = { reps, restSec: it.restSec };
    const min = setMinutes(unit, set);
    mainMin += sets * min;
    if (hasKg) mainK += sets * setKcalOf({ cat: it.cat, name: it.name, unit }, set, w);
  }
  const kit = (list) => (Array.isArray(list) ? list : []).filter(Boolean).map((x) => ({ min: kitItemMinutes(x), met: kitMetFor(x) }));
  const wk = kit(warm), ck = kit(cool);
  const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const wMin = sum(wk, (x) => x.min), cMin = sum(ck, (x) => x.min);
  const k = (a) => (hasKg ? sum(a, (x) => estimateBurn(x.met, w, x.min)) : null);
  const r = (v) => (v == null ? null : Math.round(v));
  const wK = k(wk), cK = k(ck), mK = hasKg ? mainK : null;
  return {
    warmMin: Math.round(wMin), mainMin: Math.round(mainMin), coolMin: Math.round(cMin), totalMin: Math.round(wMin + mainMin + cMin),
    warmKcal: r(wK), mainKcal: r(mK), coolKcal: r(cK), totalKcal: hasKg ? Math.round(wK + mK + cK) : null,
  };
}

module.exports = {
  proteinRangeAt, maxSafeWeeklyLossKg, maxSafeWeeklyGainKg, blendTdee, ageNow, ageFromDob, proteinBasisKg, FAT_MIN_G_PER_KG, FIBRE_FLOOR_G, MEASURED,
  activityLevelOf, autoMultiplierOf, calorieFloorOf,
  BUILD_SURPLUS_KCAL, BUILD_PACE_KG, BUILD_BMI_LIMIT, isBuilding,
  MIN_BMI, MEDICAL_FLAGS, HEALTH_STEP_IDS, toggleHealthFlag, missingPlanChoices, minHealthyKg, safetyReasons, effectiveGoalKg, safetyNotice,
  EXERCISE_CREDIT, ACTIVITY_MULTIPLIER, KCAL_PER_KG, KCAL_PER_STEP_PER_KG, DEFAULT_TARGET,
  bmr, goalDirection, expectedEnergy, dailyTarget, dayBalance,
  stepCalories, stepDistanceKm, waterTargetMl, macroTargets, BODY_TYPES, BODY_LABELS, macroRanges, rangeStatus, limitTargets, weeksToGoal, estimateBurn, REST_MET, SESSION_MET, sessionMet, calorieBalance,
  REST_SEC, TEMPO_SEC, REST_SET_MET, setWorkMinutes, setKcalOf, LEFTOVER_MET, PACE_MIN, PACE_MAX, INCLINE_MAX, metFor, metForPace, setMet, setMinutes, doseMinutes, kitItemMinutes, kitItemKcal, sessionKcalParts, sessionKcal, stepOverlapKcal, overlapMinutesOf, KIT_MET, kitMetOf, repsMid, plannedDayEstimate,
  resolveTargets, weightProgress, kcalFromMacros, macroMismatch,
  MAX_DEFICIT_SHARE, APPROVABLE_FLAGS, targetDirectionOf, weeksFor, weightAfterWeeks, paceOf,
};
