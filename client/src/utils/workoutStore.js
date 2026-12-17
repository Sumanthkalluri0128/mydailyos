// Logic behind the Workout Plans tab. Everything that decides something (which week you are in, what weight to try next,
// whether a set was a personal best, the streak) is a pure function so it can be tested with plain `node --test`.
// Only load/save at the bottom touch localStorage. Data is per person: the key carries the signed-in email.
import { PLAN_ID, SMART_ID, DAYS, dowOf } from "../data/workoutPlan.js";
import { CUSTOM_SOURCE, cleanPlans } from "./customPlans.js";
import { estimateBurn, sessionMet, sessionKcal } from "./energy";
import { cleanPending } from "./sessionDelete.js";
import { cleanFailed } from "./syncRun.js";
import { convertWeight, loadOf, setFields } from "./exerciseLoad.js";
import { regionsFor } from "./muscleMap.js";

const round1 = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------------------------------------------- dates (local, YYYY-MM-DD)
export const toStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromStr = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1, 12); }; // noon: safe across DST
export const addDays = (s, n) => { const d = fromStr(s); d.setDate(d.getDate() + n); return toStr(d); };
export const mondayOf = (s) => addDays(s, -(dowOf(fromStr(s)) - 1));
export const daysBetween = (a, b) => Math.round((fromStr(b) - fromStr(a)) / 86400000);

/** Plan week number (1-based). Week 1 starts on the Monday of the week the plan was started. */
export const weekNumber = (startDate, today) => (startDate ? Math.max(1, Math.floor(daysBetween(mondayOf(startDate), today) / 7) + 1) : 1);

/** The plan's three phases (weeks 1-2 learn, 3-4 build, 5+ progress). */
export function phaseFor(week) {
  if (week <= 2) return { id: "learn", label: "Learn the form", tip: "Light weight, same reps. Focus on clean technique." };
  if (week <= 4) return { id: "build", label: "Build up", tip: "Slightly more weight, or add 1–2 reps." };
  return { id: "progress", label: "Progress", tip: "Add one extra set on the main lifts." };
}

/** Sets for today: the plan's sets, +1 on main lifts from week 5 (the plan's "add one extra set"). */
export const setsFor = (ex, week) => (ex.main && week >= 5 && !ex.timed ? ex.sets + 1 : ex.sets);

// ---------------------------------------------------------------------------------------------------------------- history lookups
const sorted = (sessions) => [...(sessions || [])].sort((a, b) => (a.date === b.date ? (a.startedAt || 0) - (b.startedAt || 0) : a.date < b.date ? -1 : 1));

/** Your most recent logged sets for an exercise id (newest session that has done sets). */
export function lastPerformance(sessions, exId) {
  const list = sorted(sessions).reverse();
  for (const s of list) {
    const e = (s.exercises || []).find((x) => x.id === exId && (x.sets || []).some((t) => t.done));
    if (e) return { date: s.date, sets: e.sets.filter((t) => t.done), mode: e.mode || "", hands: e.hands || 0 };
  }
  return null;
}

export const topWeight = (sets) => Math.max(0, ...sets.map((s) => Number(s.w) || 0));

/**
 * What to try today. Rule (matches the plan's progression):
 *  - all sets reached the top of the rep range -> a little heavier (+2 kg upper / +5 kg lower, never above +10 %) and back to the bottom of the range
 *  - otherwise same weight, one more rep than your best last time (capped at the top of the range)
 *  - bodyweight moves have no weight: they just add reps
 *  - nothing logged yet: weeks 1-2 start light (0 kg = pick a light weight), reps at the bottom of the range
 */
export function suggestNext(ex, sessions) {
  // The smart program already worked out today's target from everything you logged (any device): trust it.
  if (ex.next && ex.next.action) {
    const t = ex.next, up = t.action === "addWeight" || t.action === "harder";
    return { w: Number(t.weightKg) || 0, r: t.action === "start" ? ex.repsMin : Number(t.reps) || ex.repsMin, up, first: t.action === "start", note: t.note || "" };
  }
  const last = lastPerformance(sessions, ex.id);
  const lower = (ex.targets || []).some((t) => t === "legs" || t === "glutes");
  if (!last) return { w: 0, r: ex.repsMin, first: true, note: ex.bw ? "Start with clean reps." : "No history yet. Pick a light weight you can control." };
  const w = topWeight(last.sets);
  const bestReps = Math.max(...last.sets.map((s) => Number(s.r) || 0));
  const allTop = last.sets.length >= Math.min(ex.sets, 2) && last.sets.every((s) => (Number(s.r) || 0) >= ex.repsMax);
  if (allTop && !ex.bw && w > 0) {
    const step = Math.min(lower ? 5 : 2, Math.max(1, round1(w * 0.1)));
    return { w: round1(w + step), r: ex.repsMin, up: true, note: `You hit ${ex.repsMax} reps on every set. Go ${step} kg heavier.` };
  }
  if (allTop && ex.bw) return { w: 0, r: ex.repsMax, up: true, note: "Top of the range. Try a harder variation, or slow the tempo." };
  return { w, r: Math.min(ex.repsMax, Math.max(ex.repsMin, bestReps + 1)), note: bestReps >= ex.repsMax ? "Same weight again." : `Last time ${bestReps} reps. Aim for one more.` };
}

// ---------------------------------------------------------------------------------------------------------------- week view
export const sessionsOnWeek = (sessions, monday) => sessions.filter((s) => s.date >= monday && s.date <= addDays(monday, 6) && s.dayId);

/** done | today | missed | upcoming | rest for each of the 7 days of the week that contains `today`. */
export function weekStrip(sessions, today, days = DAYS) {
  const monday = mondayOf(today);
  const doneIds = new Set(sessionsOnWeek(sessions, monday).map((s) => s.dayId));
  return days.map((d, i) => {
    const date = addDays(monday, i);
    let status = date > today ? "upcoming" : date === today ? "today" : "missed";
    if (doneIds.has(d.id)) status = "done";
    if (d.kind === "rest" && status !== "done") status = date < today ? "rest-past" : status === "today" ? "today" : "upcoming";
    return { day: d, date, status, isToday: date === today };
  });
}

/** Several workouts on one day, added up (what the "Done" chip shows: it used to show only the first one's minutes). */
export const totalsOfDay = (list) => {
  const l = Array.isArray(list) ? list : [];
  return { count: l.length, minutes: Math.round(l.reduce((t, s) => t + (Number(s.minutes) || 0), 0)), kcal: Math.round(l.reduce((t, s) => t + (Number(s.kcal) || 0), 0)) };
};

/** Training days in a row (rest day and recovery day do not break it). Today not done yet does not break it either.
 *  `days` is the active plan's week and `soft` the day kinds that never break the chain (the fixed plan only forgives Sunday). */
export function streak(sessions, today, days = DAYS, soft = ["rest"]) {
  const doneDates = new Set(sessions.map((s) => s.date));
  let n = 0, cursor = today;
  if (!doneDates.has(cursor)) cursor = addDays(cursor, -1); // today is still open
  for (let guard = 0; guard < 400; guard++) {
    if (doneDates.has(cursor)) { n++; cursor = addDays(cursor, -1); continue; }
    const dow = dowOf(fromStr(cursor));
    const d = days.find((x) => x.dow === dow) || days[0];
    if (soft.includes(d.kind)) { cursor = addDays(cursor, -1); continue; }  // rest days never break the chain
    break;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------- numbers
/** Kilograms lifted in all. A set stored with what it moved (`tk`: two dumbbells, body weight + extra...) counts that; older sets count the typed weight. */
export const volumeOf = (session) => Math.round((session.exercises || []).reduce((t, e) => t + (e.sets || []).reduce((s, x) => s + (x.done ? (x.tk != null ? Number(x.tk) || 0 : Number(x.w) || 0) * (Number(x.r) || 0) : 0), 0), 0));
export const setsDone = (session) => (session.exercises || []).reduce((t, e) => t + (e.sets || []).filter((x) => x.done).length, 0);

/** Rough burn of a session by its type (energy.sessionMet: lifting 5, conditioning 6, recovery 3.5, rest 2.5) from minutes and body weight; energy.estimateBurn counts only what the exercise burns. Same on the phone. */
export function estimateKcal(day, minutes, weightKg) {
  if (!(Number(weightKg) > 0)) return null;   // no guessed body weight: screens show "…" until it is known
  return Math.max(0, Math.round(estimateBurn(sessionMet(day && day.kind), Number(weightKg), Math.max(0, minutes))));
}

export function summarize(sessions) {
  const list = sessions || [];
  return {
    workouts: list.length,
    minutes: list.reduce((t, s) => t + (Number(s.minutes) || 0), 0),
    kcal: list.reduce((t, s) => t + (Number(s.kcal) || 0), 0),
    volume: list.reduce((t, s) => t + volumeOf(s), 0),
  };
}

/** Sessions in a range: week (Mon-Sun of `anchor`), month (calendar month of `anchor`) or all. */
export function inRange(sessions, range, anchor) {
  if (range === "all") return sessions;
  if (range === "month") { const p = anchor.slice(0, 7); return sessions.filter((s) => s.date.slice(0, 7) === p); }
  const m = mondayOf(anchor); return sessions.filter((s) => s.date >= m && s.date <= addDays(m, 6));
}

const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + r / 30) : 0);
/** Personal bests this session beat: heaviest set by estimated 1RM, only for lifts with a history. */
export function personalBests(session, history) {
  const prs = [];
  for (const e of session.exercises || []) {
    const mine = (e.sets || []).filter((s) => s.done && Number(s.w) > 0);
    if (!mine.length) continue;
    const best = Math.max(...mine.map((s) => e1rm(Number(s.w), Number(s.r))));
    const before = history.filter((h) => h.id !== session.id).flatMap((h) => (h.exercises || []).filter((x) => x.id === e.id).flatMap((x) => (x.sets || []).filter((s) => s.done)));
    if (!before.length) continue; // the first time you do a lift is a baseline, not a record
    const prev = Math.max(...before.map((s) => e1rm(Number(s.w) || 0, Number(s.r) || 0)));
    if (best > prev + 0.01) prs.push({ id: e.id, name: e.name, w: Math.max(...mine.map((s) => Number(s.w))) });
  }
  return prs;
}

/** The weight to prefill. If the last time was logged with another meaning (per dumbbell vs total), it is converted instead of shown wrong. */
function suggestedWeight(ex, w, sessions, pref) {
  const last = lastPerformance(sessions, ex.id);
  const was = last && last.mode;
  if (!was || !(Number(w) > 0)) return w;
  const now = loadOf(ex, pref);
  if (was === now.mode) return w;
  return convertWeight({ mode: was, hands: last.hands || 2 }, now, w);
}

// ---------------------------------------------------------------------------------------------------------------- the in-progress session
/** Build the empty log for a day: sets prefilled from the progression rule, nothing ticked. */
export function newActive(day, { week, sessions, swaps, today, modes, now = Date.now() }) {
  const sets = {}, checks = {}, choices = {}, chosen = {};
  for (const b of day.blocks) {
    if (b.type !== "sets") continue;
    for (const base of b.items) {
      const ex = swaps && swaps[base.id] ? (base.alts.find((a) => a.id === swaps[base.id]) ? { ...base, ...base.alts.find((a) => a.id === swaps[base.id]), sets: base.sets, reps: base.reps, repsMin: base.repsMin, repsMax: base.repsMax, from: base.id } : base) : base;
      const n = setsFor(base, week), s = suggestNext(ex, sessions);
      const pref = modes && modes[base.id] ? modes[base.id] : "";
      if (pref) chosen[base.id] = pref;                              // a weight meaning the person picked earlier (each hand / total ...) is remembered for next time
      const w = suggestedWeight(ex, s.w, sessions, pref);
      sets[base.id] = Array.from({ length: n }, () => ({ w, r: base.timed ? base.repsMin : s.r, done: false }));
    }
  }
  // A smart day can change under you (the week slides) and a personal plan can be edited or deleted mid-workout, so the session keeps its own copy of the day it started from.
  return { id: `ws-${now.toString(36)}`, dayId: day.id, date: today, startedAt: now, lastActiveAt: now, pausedMs: 0, pausedAt: 0, sets, checks, choices, modes: chosen, skipped: {}, step: 0, pain: [], ...(day.source === SMART_ID || day.source === CUSTOM_SOURCE ? { day } : {}) };
}

/** Seconds on the clock, excluding paused time. */
export const elapsedSec = (a, now = Date.now()) => Math.max(0, Math.floor((((a.pausedAt || now) - a.startedAt) - (a.pausedMs || 0)) / 1000));

/** No taps for this long before Finish means the workout was left running and forgotten. */
export const IDLE_GAP_MS = 2 * 60 * 60 * 1000;
/** Time still counted after the last tap of a forgotten workout (the set being done when the device was put down). */
export const IDLE_GRACE_MS = 10 * 60 * 1000;
/** Longest workout the server accepts (the Smart plan stores minutes up to 600). */
export const MAX_SESSION_SEC = 600 * 60;
/** The moment a workout really ended: "now", unless nothing was touched for IDLE_GAP_MS, then the last tap plus a short grace. A paused workout is left alone; one saved before this stamp existed is never trimmed. */
export const countedEnd = (a, now = Date.now()) => (a.lastActiveAt && !a.pausedAt && now - a.lastActiveAt > IDLE_GAP_MS ? a.lastActiveAt + IDLE_GRACE_MS : now);
/** Seconds to save: real time minus pauses, minus a forgotten tail, never above what the server accepts. */
export const countedSec = (a, now = Date.now()) => Math.min(MAX_SESSION_SEC, elapsedSec(a, countedEnd(a, now)));

/**
 * What the shared calorie model (energy.sessionKcal) needs from a running workout: the DONE sets (category, name, unit, reps) and the warm-up / cool-down items
 * that were ticked (dose + MET). Same alternatives (swaps) as finishActive, so the summary and the saved record cannot disagree.
 */
export function kcalInputs(active, day, swaps) {
  const sets = [], warm = [], cool = [];
  for (const b of day.blocks) {
    if (b.type === "sets") {
      for (const base of b.items) {
        if (active.skipped[base.id]) continue;
        const alt = swaps && swaps[base.id] ? base.alts.find((x) => x.id === swaps[base.id]) : null;
        const named = alt ? { ...base, ...alt } : base;
        const cat = named.cat || ((named.targets || []).includes("core") ? "core" : (named.targets || []).includes("cardio") ? "cardio" : "");
        for (const s of (active.sets[base.id] || []).filter((x) => x.done)) sets.push({ cat, name: named.name, unit: named.timed ? "sec" : "reps", reps: Number(s.r) || 0 });
      }
    } else if (b.type === "check" && (b.id === "warm" || b.id === "cool")) {
      for (const it of b.items) if (active.checks && active.checks[it.id]) (b.id === "warm" ? warm : cool).push({ dose: it.dose, met: it.met });
    }
  }
  return { sets, warm, cool };
}
/** The exercises a running or finished workout actually TRAINED, for the muscle pictures: only ticked sets, `sets` = how many. */
export function trainedExercises(active, day, swaps) {
  const by = new Map();
  for (const s of kcalInputs(active, day, swaps).sets) { const e = by.get(s.name) || { name: s.name, cat: s.cat, sets: 0 }; e.sets += 1; by.set(s.name, e); }
  return [...by.values()];
}
/** The same for a SAVED record (History): the exercises with ticked sets. */
export const recordExercises = (rec) => ((rec && rec.exercises) || []).map((e) => ({ name: e.name, sets: (e.sets || []).filter((x) => x.done !== false).length })).filter((e) => e.sets > 0);

/** Kcal of a running or finished workout from the ONE shared model. null when the body weight is not a real number (nothing is guessed). */
export function activeKcal(active, day, { swaps, weightKg, now = Date.now() }) {
  const { sets, warm, cool } = kcalInputs(active, day, swaps);
  return sessionKcal({ sets, kg: Number(weightKg), countedMinutes: countedSec(active, now) / 60, warm, cool });
}

/** Turn the active session into a saved record (only ticked sets are kept). */
export function finishActive(active, day, { swaps, weightKg, feel, notes, now = Date.now() }) {
  const exercises = [];
  for (const b of day.blocks) {
    if (b.type !== "sets") continue;
    for (const base of b.items) {
      if (active.skipped[base.id]) continue;
      const alt = swaps && swaps[base.id] ? base.alts.find((x) => x.id === swaps[base.id]) : null;
      const named = alt ? { ...base, ...alt } : base;
      const load = loadOf(named, active.modes && active.modes[base.id]);   // what the typed weight means for THIS exercise (each hand, total, body weight, assist)
      const sets = (active.sets[base.id] || []).filter((s) => s.done).map((s) => ({ w: Number(s.w) || 0, r: Number(s.r) || 0, done: true, ...setFields(load, Number(s.w) || 0, weightKg), ...(Number(s.rpe) >= 1 && Number(s.rpe) <= 10 ? { rpe: Number(s.rpe) } : {}) }));
      if (sets.length) {
        const reg = regionsFor(named);
        exercises.push({ id: alt ? alt.id : base.id, name: alt ? alt.name : base.name, from: alt ? base.name : "", sets, ...(load.asks ? { mode: load.mode, ...(load.mode === "each" ? { hands: load.hands } : {}) } : {}), muscles: reg.primary, ...(base.timed ? { timed: true } : {}), ...(base.slot ? { slot: base.slot } : {}) });
      }
    }
  }
  const minutes = Math.max(1, Math.round(countedSec(active, now) / 60));
  const items = day.blocks.flatMap((b) => (b.type === "check" ? b.items : b.type === "options" ? b.options.flatMap((o) => o.items) : []));
  return {
    id: active.id, planId: day.source === SMART_ID ? SMART_ID : day.source === CUSTOM_SOURCE && day.planId ? day.planId : PLAN_ID, date: active.date, dayId: day.id, title: `Day ${day.n}: ${day.title}`, startedAt: active.startedAt,
    ...(day.source === SMART_ID ? { sessionId: day.sessionId || "", way: day.way || "gym", pain: active.pain || [] } : {}),
    minutes, kcal: activeKcal(active, day, { swaps, weightKg, now }), feel: feel || "", notes: String(notes || "").slice(0, 300),
    exercises, checks: Object.values(active.checks).filter(Boolean).length, checksTotal: items.length,
  };
}

// ---------------------------------------------------------------------------------------------------------------- storage
const KEY = (owner) => `ff-wp-v1:${owner || "guest"}`;
export const emptyState = () => ({ startDate: "", swaps: {}, favs: [], sessions: [], active: null, weightKg: null, unit: "kg", synced: {}, source: "auto", way: {}, plans: [], pendingDeletes: [], failed: {} });  // failed: finished workouts the server refused, { id: { reason, at } }, shown in History with a Try again button // pendingDeletes: finished workouts deleted here whose server entry still has to go (see sessionDelete.js)

export function loadState(owner) {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(owner)) || "null");
    if (raw && typeof raw === "object") return { ...emptyState(), ...raw, source: raw.source === "smart" ? "auto" : (raw.source || "auto"), swaps: raw.swaps || {}, favs: raw.favs || [], sessions: Array.isArray(raw.sessions) ? raw.sessions : [], synced: raw.synced || {}, plans: cleanPlans(raw.plans), pendingDeletes: cleanPending(raw.pendingDeletes), failed: cleanFailed(raw.failed) };
  } catch { /* corrupt or private mode: start fresh */ }
  return emptyState();
}
export function saveState(owner, state) {
  try { localStorage.setItem(KEY(owner), JSON.stringify(state)); return true; } catch { return false; }
}
