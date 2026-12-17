// GENERATED from packages/shared/src/activePlan.js. Do not edit this copy: change the source, then run: node tools/syncShared.mjs
// THE resolver for "which workout plan is active". Server, web and phone all use this file (tools/syncShared.mjs copies it).
// Pure: no database, network or React. Calories and minutes are never worked out here: callers pass energy.plannedDayEstimate.

/** The Classic 7-day week (the phone's version is the real one; a phone test keeps data/workoutPlan.ts equal to this). */
const CLASSIC_WEEK = [
  { dow: 1, title: "Upper Body A", kind: "strength", items: [
    {"id":"incline-pushup","name":"Incline Push-up","cat":"Chest","unit":"reps","sets":3,"reps":"8-12"},
    {"id":"seated-cable-row","name":"Seated Cable Row","cat":"Back","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"db-shoulder-press","name":"DB Shoulder Press","cat":"Shoulders","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"lateral-raise","name":"Lateral Raise","cat":"Shoulders","unit":"reps","sets":2,"reps":"12-15"},
    {"id":"db-biceps-curl","name":"DB Biceps Curl","cat":"Arms","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"triceps-pushdown","name":"Triceps Pushdown","cat":"Arms","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"dead-bug","name":"Dead Bug","cat":"Core","unit":"reps","sets":2,"reps":"8-10"}] },
  { dow: 2, title: "Lower Body A", kind: "strength", items: [
    {"id":"bodyweight-squat","name":"Bodyweight Squat","cat":"Legs","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"leg-press","name":"Leg Press","cat":"Legs","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"rdl","name":"Romanian Deadlift (RDL)","cat":"Legs","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"leg-curl","name":"Leg Curl (Seated or Lying)","cat":"Legs","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"glute-bridge","name":"Floor Glute Bridge","cat":"Glutes","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"step-up","name":"Step-Up (Low Box)","cat":"Legs","unit":"reps","sets":2,"reps":"8-10"},
    {"id":"calf-raise","name":"Calf Raise","cat":"Legs","unit":"reps","sets":3,"reps":"12-15"},
    {"id":"plank","name":"Plank","cat":"Core","unit":"sec","sets":3,"reps":"20-40"}] },
  { dow: 3, title: "Active Recovery", kind: "active", items: [
    {"id":"treadmill-walk","name":"Treadmill Walk","cat":"Cardio","unit":"min","sets":1,"reps":"20-30"},
    {"id":"bird-dog","name":"Bird Dog","cat":"Core","unit":"reps","sets":2,"reps":"8-10"}] },
  { dow: 4, title: "Upper Body B", kind: "strength", items: [
    {"id":"chest-press-machine","name":"Machine Chest Press","cat":"Chest","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"lat-pulldown","name":"Lat Pulldown","cat":"Back","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"seated-db-press","name":"Seated DB Shoulder Press","cat":"Shoulders","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"face-pull","name":"Face Pull (Cable/Band)","cat":"Shoulders","unit":"reps","sets":2,"reps":"12-15"},
    {"id":"hammer-curl","name":"Hammer Curl","cat":"Arms","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"overhead-triceps-ext","name":"Overhead Triceps Extension (DB)","cat":"Arms","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"russian-twist","name":"Russian Twist","cat":"Core","unit":"reps","sets":2,"reps":"12-16"}] },
  { dow: 5, title: "Lower Body B", kind: "strength", items: [
    {"id":"goblet-squat","name":"Goblet Squat","cat":"Legs","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"db-rdl","name":"Dumbbell RDL","cat":"Legs","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"hip-thrust","name":"Hip Thrust (Bench)","cat":"Glutes","unit":"reps","sets":3,"reps":"10-12"},
    {"id":"leg-extension","name":"Leg Extension (Machine)","cat":"Legs","unit":"reps","sets":2,"reps":"12-15"},
    {"id":"seated-leg-curl","name":"Seated Leg Curl","cat":"Legs","unit":"reps","sets":2,"reps":"10-12"},
    {"id":"reverse-lunge","name":"Reverse Lunge","cat":"Legs","unit":"reps","sets":2,"reps":"8-10"},
    {"id":"standing-calf-raise","name":"Standing Calf Raise (with Support)","cat":"Legs","unit":"reps","sets":3,"reps":"12-15"},
    {"id":"side-plank","name":"Side Plank (Beginner, Knees)","cat":"Core","unit":"sec","sets":2,"reps":"15-30"}] },
  { dow: 6, title: "Conditioning", kind: "conditioning", items: [
    {"id":"bw-circuit","name":"Bodyweight Circuit","cat":"Cardio","unit":"min","sets":1,"reps":"12-15"},
    {"id":"treadmill-walk","name":"Treadmill Walk","cat":"Cardio","unit":"min","sets":1,"reps":"10-15"},
    {"id":"plank","name":"Plank","cat":"Core","unit":"sec","sets":2,"reps":"20-40"}] },
  { dow: 7, title: "Rest & Recover", kind: "rest", items: [] },
];

const PLAN_SPAN_DAYS = 14;                                   // how far ahead planner items are made from the active plan
const DEFAULT_WARM = [{ id: 'default-warmup', dose: '6 min', met: 3 }]; // the phone's generic warm-up for a strength day without its own
const PLANNER_KIND = { strength: 'strength', active: 'cardio', conditioning: 'conditioning' };

const cap = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1) : '');
const posInt = (x, d) => { const v = Math.round(Number(x)); return Number.isFinite(v) && v > 0 ? v : d; };
const isoAdd = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekdayIndex = (date) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
const CATS = { chest: 'Chest', back: 'Back', shoulders: 'Shoulders', arms: 'Arms', legs: 'Legs', glutes: 'Glutes', core: 'Core', cardio: 'Cardio' };
const catOf = (c) => CATS[String(c || '').toLowerCase()] || 'Core';

/** The stored choice checked against the plans that exist. lost: the chosen own plan is gone, so the choice is now automatic. */
function resolveSource({ source = 'auto', plans = [] } = {}) {
  if (String(source).startsWith('custom:')) {
    const plan = (plans || []).find((p) => `custom:${p.id}` === source);
    return plan ? { source, plan, lost: false } : { source: 'auto', plan: null, lost: true };
  }
  return { source: source === 'classic' ? 'classic' : 'auto', plan: null, lost: false };
}

function customDays(plan) {
  return [1, 2, 3, 4, 5, 6, 7].map((dow) => {
    const d = (plan.days || []).find((x) => Number(x && x.dow) === dow) || {};
    const items = (d.items || []).filter((i) => i && i.id).map((i) => ({ id: i.id, name: i.name || i.id, cat: catOf(i.cat), unit: i.unit === 'min' || i.unit === 'sec' ? i.unit : 'reps', sets: posInt(i.sets, 3), reps: String(i.reps || '8-12') }));
    if (!items.length) return { dow, title: 'Rest & Recover', kind: 'rest', items };
    const cardio = items.every((i) => i.cat === 'Cardio');
    return { dow, title: String(d.title || '').trim() || `Workout ${dow}`, kind: cardio ? 'active' : 'strength', items, warm: d.warm || [], cool: d.cool || [] };
  });
}

const smartItem = (e) => {
  const lo = posInt(e.repsLo, 8), hi = posInt(e.repsHi, lo);
  const target = (e.targets || []).find((t) => CATS[t]);
  return { id: e.id, name: cap(e.name), cat: catOf(target), unit: e.unit === 'seconds' ? 'sec' : 'reps', sets: posInt(e.setsToday || e.sets, 3), reps: lo === hi ? String(lo) : `${lo}-${hi}` };
};

/** The server's Smart week. pattern = true: the plain weekly pattern (used for dates after this week: missed/passed marks do not carry over). */
function smartDays(program, pattern = false) {
  const sessions = new Map((program.sessions || []).map((s) => [s.id, s]));
  return (program.week || []).slice(0, 7).map((w, i) => {
    const base = { dow: i + 1, date: w.date || '' };
    const passed = !pattern && ['notdone', 'past', 'skipped'].includes(w.status);
    const s = w.kind === 'train' && !passed ? sessions.get(w.sessionId) : null;
    if (s) {
      const ways = {};
      if (s.homeBackup && (s.homeBackup.exercises || []).length) ways.home = (s.homeBackup.exercises).map(smartItem);
      if (s.quick && (s.quick.exercises || []).length) ways.quick = s.quick.exercises.map((e) => ({ ...smartItem(e), sets: posInt(s.quick.rounds, 2), reps: String(e.reps || '10').replace(/\s*to\s*/i, '-').replace(/\s*reps?\s*$/i, '') }));
      return { ...base, title: s.title + (s.light ? ' (light)' : ''), kind: 'strength', items: (s.exercises || []).map(smartItem), ways };
    }
    if (w.kind === 'active') return { ...base, title: 'Easy cardio', kind: 'active', items: [], minutes: posInt(w.minutes, 30) };
    return { ...base, title: 'Rest & reset', kind: 'rest', items: [] };
  });
}

/**
 * The one plan in use.
 *   source        the stored choice: 'auto' | 'classic' | 'custom:<id>'
 *   plans         the person's own plans
 *   program       the Smart program, or null when it is not ready for this week (or switched off)
 * planSource says what is really running: 'smart' | 'classic' | 'custom:<id>'.
 */
function activePlan({ source = 'auto', plans = [], program = null } = {}) {
  const r = resolveSource({ source, plans });
  if (r.plan) return { planSource: r.source, name: r.plan.name || 'My plan', lost: false, days: customDays(r.plan), nextDays: null };
  if (r.source !== 'classic' && program && (program.week || []).length) return { planSource: 'smart', name: 'Smart program', lost: r.lost, days: smartDays(program), nextDays: smartDays(program, true) };
  return { planSource: 'classic', name: 'Classic 7-day', lost: r.lost, days: CLASSIC_WEEK, nextDays: null };
}

/** Minutes and kcal of one day, from the shared estimator. A cardio day without a list: its own minutes, kcal from cardioKcal(minutes). */
function estimateDay(day, kg, plannedDayEstimate, cardioKcal) {
  if (!day || day.kind === 'rest') return { totalMin: 0, totalKcal: kg > 0 ? 0 : null };
  if (!(day.items || []).length && day.minutes) return { totalMin: day.minutes, totalKcal: kg > 0 && cardioKcal ? cardioKcal(day.minutes) : null };
  const main = day.items.map((i) => ({ cat: i.cat, name: i.name, unit: i.unit, sets: i.sets, reps: i.reps }));
  const e = plannedDayEstimate({ main, warm: day.warm || (day.kind === 'strength' ? DEFAULT_WARM : []), cool: day.cool || [], kg: kg > 0 ? kg : undefined });
  return { totalMin: e.totalMin, totalKcal: e.totalKcal };
}

/** The planner items the active plan asks for, today .. today + span - 1. Rest days make none. */
function datedItems({ plan, today, plannedDayEstimate, span = PLAN_SPAN_DAYS }) {
  const out = [];
  for (let n = 0; n < span; n += 1) {
    const date = isoAdd(today, n);
    const i = weekdayIndex(date);
    const exact = plan.days[i];
    const day = exact && exact.date && exact.date !== date && plan.nextDays ? plan.nextDays[i] : exact;
    if (!day || day.kind === 'rest') continue;
    out.push({
      date, kind: PLANNER_KIND[day.kind] || 'custom', title: String(day.title).slice(0, 80),
      minutes: Math.min(300, estimateDay(day, 0, plannedDayEstimate).totalMin),
      exercises: (day.items || []).slice(0, 30).map((x) => ({ name: String(x.name).slice(0, 60), sets: x.sets, reps: parseInt(x.reps, 10) || 0, kg: 0 })),
      planSource: plan.planSource,
    });
  }
  return out;
}

const dismissKey = (planSource, date) => `${planSource}|${date}`;
const signature = (i) => JSON.stringify([i.planSource, i.kind, i.title, i.minutes, (i.exercises || []).map((e) => [e.name, e.sets, e.reps])]);

/**
 * What has to change so the planner matches the active plan. Only untouched generated items (planSource set, still planned, not covered by a
 * logged workout, today or later) may be removed. Hand-made, done and skipped items are never touched and never duplicated.
 */
function reconcileItems({ existing = [], desired = [], today, dismissed = [] }) {
  const open = (i) => !!i.planSource && i.date >= today && i.status === 'planned' && !i.done;
  const gone = new Set(dismissed);
  const want = new Map(desired.map((d) => [d.date, d]));
  const settled = new Set(existing.filter((i) => i.planSource && !open(i)).map((i) => i.date));
  const taken = new Set(existing.filter((i) => !open(i)).map((i) => `${i.date}|${i.kind}|${i.title}`));
  const covered = new Set(), remove = [], keep = [];
  for (const i of existing) {
    if (!open(i)) { keep.push(i); continue; }
    const d = want.get(i.date);
    if (d && !covered.has(i.date) && signature(d) === signature(i)) { covered.add(i.date); keep.push(i); } else remove.push(i);
  }
  const create = desired.filter((d) => !covered.has(d.date) && !settled.has(d.date) && !gone.has(dismissKey(d.planSource, d.date)) && !taken.has(`${d.date}|${d.kind}|${d.title}`));
  return { create, remove, keep };
}

module.exports = { CLASSIC_WEEK, PLAN_SPAN_DAYS, resolveSource, smartDays, activePlan, estimateDay, datedItems, reconcileItems, dismissKey };
