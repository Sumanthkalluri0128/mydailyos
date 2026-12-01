// History: what you did over a week / month / all time, and how it compares. Pure (no React, no storage, no network): the website and the phone both use THIS file.
//
//   mergeWorkouts(local, remote, { hidden })  one list of finished workouts: this device's own plus the ones the server has (done on the phone, another browser,
//                                             or before this browser's storage was cleared). The same workout (same id) is counted once, this device's copy wins.
//   muscleReport(workouts)                    -> { tally, levels, groups, top, secondaryOnly, untrained, sets, days }   what the muscles got, for the single body figure and the list
//   periodBounds(range, anchor)               -> { from, to } (inclusive YYYY-MM-DD, or null for all time)
//   previousAnchor(range, anchor)             -> the anchor of the period before
//   compare(cur, prev)                        -> { workouts, minutes, kcal, volume, sets } each { now, before, diff, pct } (pct null when there was nothing before)
//   weekBars(workouts, today, weeks)          -> [{ monday, workouts, sets, volume, minutes }] oldest first: the little progress chart
import { GROUPS, REGIONS, REGION, regionsFor, groupsOf, summaryLine } from './muscleMap.js';

const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

// ---------------------------------------------------------------------------------------------------------------- dates (local YYYY-MM-DD, no Date maths on UTC)
const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromStr = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1, 12); };
const addDays = (s, n) => { const d = fromStr(s); d.setDate(d.getDate() + n); return toStr(d); };
const mondayOf = (s) => { const d = fromStr(s); return addDays(s, -((d.getDay() + 6) % 7)); };

/** Inclusive bounds of a period, or null for all time. */
export function periodBounds(range, anchor) {
  if (range === 'all') return null;
  if (range === 'day') { const d = String(anchor).slice(0, 10); return { from: d, to: d }; }
  if (range === 'month') { const p = String(anchor).slice(0, 7); const d = fromStr(`${p}-01`); d.setMonth(d.getMonth() + 1, 0); return { from: `${p}-01`, to: toStr(d) }; }
  const m = mondayOf(anchor); return { from: m, to: addDays(m, 6) };
}
/** The same kind of period, one step back. */
export function previousAnchor(range, anchor) {
  if (range === 'day') return addDays(String(anchor).slice(0, 10), -1);
  if (range === 'month') { const d = fromStr(`${String(anchor).slice(0, 7)}-01`); d.setMonth(d.getMonth() - 1, 1); return toStr(d); }
  return addDays(mondayOf(anchor), -7);
}
export const within = (list, bounds) => (bounds ? (list || []).filter((s) => s.date >= bounds.from && s.date <= bounds.to) : (list || []).slice());

// ---------------------------------------------------------------------------------------------------------------- merge this device's workouts with the server's
/**
 * @param local   finished workouts kept on this device (workoutStore records)
 * @param remote  workouts from GET /api/lifts/workouts (same shape: id, date, title, minutes, kcal, feel, notes, exercises: [{ id, name, sets: [{ r, w, tk, done }] }])
 * @param hidden  ids that were deleted here (a deleted workout must not come back from the server before the server has dropped it)
 * Each item of the result has `from`: 'device' | 'server'. Newest day first, newest start first within a day.
 */
export function mergeWorkouts(local, remote, { hidden = [] } = {}) {
  const gone = new Set(hidden);
  const seen = new Set();
  const out = [];
  for (const s of local || []) { if (!s || !s.id || seen.has(s.id)) continue; seen.add(s.id); out.push({ ...s, from: 'device' }); }
  for (const s of remote || []) {
    if (!s || !s.id || seen.has(s.id) || gone.has(s.id) || !s.date) continue;
    seen.add(s.id);
    out.push({ ...s, from: 'server', startedAt: num(s.startedAt) });
  }
  return out.sort((a, b) => (a.date === b.date ? num(b.startedAt) - num(a.startedAt) : a.date < b.date ? 1 : -1));
}

// ---------------------------------------------------------------------------------------------------------------- muscles of a list of workouts
/** The done exercises of a workout as { name, cat, sets, muscles }. */
export const doneExercises = (w) => ((w && w.exercises) || []).map((e) => ({ id: e.id, name: e.name, cat: e.cat || '', slot: e.slot || '', muscles: e.muscles || [], sets: (e.sets || []).filter((x) => x.done !== false).length })).filter((e) => e.sets > 0);

/** What one workout works: region -> { level, sets }. The name rules decide; when none fits, the muscles the exercise was saved with (main muscles) are used. */
function tallyWorkout(w) {
  const out = {};
  for (const ex of doneExercises(w)) {
    let { primary, secondary } = regionsFor(ex);
    if (!primary.length && !secondary.length) primary = (ex.muscles || []).filter((id) => REGION[id]);
    const sets = Math.max(1, ex.sets);
    const put = (id, level, n) => { const t = out[id] || (out[id] = { level: 'secondary', sets: 0, names: [] }); if (level === 'primary') t.level = 'primary'; t.sets += n; if (!t.names.includes(ex.name)) t.names.push(ex.name); };
    primary.forEach((id) => put(id, 'primary', sets));
    secondary.forEach((id) => { if (!primary.includes(id)) put(id, 'secondary', Math.ceil(sets / 2)); });
  }
  return out;
}

/**
 * Everything the muscle picture and list need for a period.
 *   levels     { [region]: { level: 'primary' | 'secondary', sets, days } }   -> bodyFigure.figureFills
 *   groups     muscleMap.groupsOf(tally): every muscle of each group touched, so you see which parts
 *   top        the muscle groups by sets, busiest first: [{ group, label, sets, days, share (0-1) }]
 *   secondaryOnly groups touched only as helper muscles (amber on the figure)
 *   untrained  groups with no primary or secondary involvement (grey on the figure)
 *   sets, days total sets done and the number of different days trained
 */
export function muscleReport(workouts) {
  const levels = {};
  const dayList = new Set();
  for (const w of workouts || []) {
    const t = tallyWorkout(w);
    if (Object.keys(t).length) dayList.add(w.date);
    for (const [id, x] of Object.entries(t)) {
      const l = levels[id] || (levels[id] = { level: 'secondary', sets: 0, days: new Set(), names: [] });
      if (x.level === 'primary') l.level = 'primary';
      l.sets += x.sets; l.days.add(w.date);
      for (const n of x.names) if (!l.names.includes(n)) l.names.push(n);
    }
  }
  const flat = Object.fromEntries(Object.entries(levels).map(([id, x]) => [id, { level: x.level, sets: x.sets, days: x.days.size, names: x.names }]));
  const groups = groupsOf(flat);
  const top = GROUPS.map(([group, label]) => {
    const ids = REGIONS.filter((r) => r.group === group).map((r) => r.id);
    const mine = ids.map((id) => flat[id]).filter((x) => x && x.level === 'primary');
    const days = new Set(); ids.forEach((id) => { if (levels[id] && levels[id].level === 'primary') levels[id].days.forEach((d) => days.add(d)); });
    return { group, label, sets: Math.max(0, ...mine.map((x) => x.sets)), days: days.size,   // sets = the busiest part of the group (adding the parts would count one squat set four times)
      parts: mine.length, of: ids.length };
  }).filter((g) => g.sets > 0).sort((a, b) => b.sets - a.sets);
  const most = Math.max(1, ...top.map((g) => g.sets));
  top.forEach((g) => { g.share = g.sets / most; });
  // Keep the textual summary consistent with the figure's three states:
  // primary = direct focus, secondary = helper involvement, absent = not worked.
  const direct = new Set(top.map((g) => g.group));
  const touched = new Set(GROUPS.filter(([group]) => REGIONS.some((r) => r.group === group && flat[r.id])) .map(([group]) => group));
  const secondaryOnly = GROUPS
    .filter(([group]) => touched.has(group) && !direct.has(group))
    .map(([, label]) => label);
  const untrained = GROUPS
    .filter(([group]) => !touched.has(group))
    .map(([, label]) => label);
  const sets = (workouts || []).reduce((n, w) => n + doneExercises(w).reduce((m, e) => m + e.sets, 0), 0);
  return { tally: flat, levels: flat, groups, top, secondaryOnly, untrained, sets, days: dayList.size, line: summaryLine(flat, 6) };
}

// ---------------------------------------------------------------------------------------------------------------- progress
const totals = (list) => ({
  workouts: list.length,
  minutes: list.reduce((n, s) => n + num(s.minutes), 0),
  kcal: list.reduce((n, s) => n + num(s.kcal), 0),
  volume: list.reduce((n, s) => n + (s.exercises || []).reduce((t, e) => t + (e.sets || []).reduce((m, x) => m + (x.done !== false ? (x.tk != null ? num(x.tk) : num(x.w)) * num(x.r) : 0), 0), 0), 0),
  sets: list.reduce((n, s) => n + doneExercises(s).reduce((m, e) => m + e.sets, 0), 0),
});
/** This period against the one before it: for each number { now, before, diff, pct } (pct is null when there was nothing before to compare with). */
export function compare(cur, prev) {
  const a = totals(cur || []), b = totals(prev || []);
  const out = {};
  for (const k of Object.keys(a)) {
    const now = Math.round(a[k]), before = Math.round(b[k]);
    out[k] = { now, before, diff: now - before, pct: before > 0 ? Math.round(((now - before) / before) * 100) : null };
  }
  return out;
}

/** The last `weeks` weeks (Monday to Sunday, the current one last): workouts, sets, kg lifted, minutes. The bars of the progress chart. */
export function weekBars(workouts, today, weeks = 8) {
  const first = addDays(mondayOf(today), -7 * (weeks - 1));
  const out = [];
  for (let i = 0; i < weeks; i++) {
    const monday = addDays(first, 7 * i);
    const list = within(workouts, { from: monday, to: addDays(monday, 6) });
    const t = totals(list);
    out.push({ monday, workouts: t.workouts, sets: t.sets, volume: Math.round(t.volume), minutes: Math.round(t.minutes) });
  }
  return out;
}
