// Turns stored lift entries into what a person wants to see: for each exercise, the last time, the best ever, and the trend.
// Pure (no database): unit-tested in test/liftSummary.unit.test.js.
//
// "Better" depends on what the number means: more is better, except for an assisted machine, where LESS help is better.
const { addDays, diffDays } = require('./dates');
const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const r1 = (x) => Math.round(x * 10) / 10;

const MODES = ['each', 'total', 'bw', 'assist', 'none'];
const better = (mode, a, b) => (mode === 'assist' ? a < b : a > b);

/** Epley estimate of the one-rep max in total kg (0 when the set is not loaded). */
function est1RM(kg, reps) { const k = num(kg), r = Math.min(30, Math.max(0, num(reps))); return k > 0 && r > 0 ? r1(r === 1 ? k : k * (1 + r / 30)) : 0; }

/** The one number that stands for a day on a chart: the heaviest typed weight (for assist: the least help; for body weight with nothing added: the most reps). */
function dayTop(e) {
  const sets = Array.isArray(e.sets) ? e.sets : [];
  if (!sets.length) return 0;
  if (e.mode === 'assist') return Math.min(...sets.map((s) => num(s.weightKg)));
  const heavy = Math.max(...sets.map((s) => num(s.weightKg)));
  if (e.mode === 'bw' && heavy === 0) return 0;
  return heavy;
}
const dayReps = (e) => (e.sets || []).reduce((n, s) => n + num(s.reps), 0);
const dayBestReps = (e) => Math.max(0, ...(e.sets || []).map((s) => num(s.reps)));


// ---- Progress: "am I getting stronger, holding, or slipping?" -------------------------------------------------------------
// One day of a lift is reduced to ONE score: the best estimated one-rep max of any set, so extra reps count as progress
// (20 kg x 8 -> 20 kg x 11 is real progress even though the top weight is the same). The load is the TOTAL moved
// (an assisted machine's total already means "body weight minus help", so LESS help scores higher). A body-weight move with no
// load recorded falls back to its best set of reps. The score is shown per hand for dumbbell lifts.
const QUARTER_DAYS = 91;         // the 3-month view compares 13 weeks with the 13 before
const WINDOW_DAYS = 28;          // recent = the last 4 weeks, prior = the 4 weeks before that
const MIN_SESSIONS = 2;          // days needed in EACH window before a verdict is worth showing
const CHANGE_PCT = 2.5;          // within +/- this much is "same"
const GAIN_PCT = 1;              // a day only counts as a new high when it beats the old best by this much (rounding noise is not progress)
const PLATEAU_SESSIONS = 3, PLATEAU_DAYS = 14;

const setLoad = (e, s) => { const t = num(s.totalKg); return t > 0 ? t : (e.mode === 'assist' ? 0 : num(s.weightKg)); };
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The best set of one day: { score, weightKg, reps } by estimated max (or by reps when no load is recorded). score is 0 when the day cannot be scored. */
function dayBest(e, metric) {
  let best = { score: 0, weightKg: 0, reps: 0 };
  const per = e.mode === 'each' && num(e.hands) > 0 ? num(e.hands) : 1;      // dumbbell lifts: show the number for ONE dumbbell
  for (const s of e.sets || []) {
    const reps = num(s.reps);
    const score = metric === 'reps' ? reps : r1(est1RM(setLoad(e, s), reps) / per);
    if (score > best.score) best = { score, weightKg: num(s.weightKg), reps };
  }
  return best;
}

function progressOf(g, today, series) {
  const metric = g.list.some((e) => (e.sets || []).some((s) => setLoad(e, s) > 0 && num(s.reps) > 0)) ? 'e1rm' : 'reps';
  const scored = g.list.map((e) => ({ date: e.date, ...dayBest(e, metric) }));
  series.forEach((p, i) => { p.score = scored[i].score; });
  // one day counts once, however many places logged it: the best of that day
  const byDate = new Map();
  for (const d of scored) if (d.score > 0 && (!byDate.has(d.date) || d.score > byDate.get(d.date).score)) byDate.set(d.date, d);
  const days = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const compare = (span) => {
    const pick = (from, to) => {
      const inWin = days.filter((d) => { const age = diffDays(d.date, today); return age >= from && age < to; });
      if (!inWin.length) return null;
      const top = inWin.reduce((a, b) => (b.score > a.score ? b : a));
      return { sessions: inWin.length, score: top.score, weightKg: top.weightKg, reps: top.reps };
    };
    const recent = pick(0, span), prior = pick(span, span * 2);
    const rs = recent ? recent.sessions : 0, ps = prior ? prior.sessions : 0;
    let verdict = 'unknown', pct = null;
    if (rs >= MIN_SESSIONS && ps >= MIN_SESSIONS && prior.score > 0) {
      pct = r1(((recent.score - prior.score) / prior.score) * 100);
      verdict = pct > CHANGE_PCT ? 'up' : pct < -CHANGE_PCT ? 'down' : 'same';
    }
    return { verdict, pct, recent, prior, rs, ps };
  };
  const m4 = compare(WINDOW_DAYS), m3 = compare(QUARTER_DAYS);
  const { verdict, pct, recent, prior, rs, ps } = m4;
  // since you started: your best of the first days vs your best of the latest days (can go DOWN, unlike "best ever vs first day")
  let allTime = null;
  if (days.length >= 2) {
    const k = Math.min(2, days.length >> 1);
    const top = (list) => list.reduce((a, b) => (b.score > a.score ? b : a));
    const a = top(days.slice(0, k)), b = top(days.slice(-k)), span = diffDays(days[0].date, days[days.length - 1].date);
    if (a.score > 0 && span >= 14) {
      const ap = r1(((b.score - a.score) / a.score) * 100);
      allTime = { verdict: ap > CHANGE_PCT ? 'up' : ap < -CHANGE_PCT ? 'down' : 'same', pct: ap, since: days[0].date, sessions: days.length, first: { score: a.score, weightKg: a.weightKg, reps: a.reps }, now: { score: b.score, weightKg: b.weightKg, reps: b.reps } };
    }
  }
  // plateau: the last day that beat everything before it, and how many days have passed since
  let lastGain = -1, runBest = 0;
  days.forEach((d, i) => { if (i === 0 || d.score > runBest * (1 + GAIN_PCT / 100)) lastGain = i; runBest = Math.max(runBest, d.score); });
  const stalled = days.length - 1 - lastGain, stalledDays = lastGain >= 0 ? diffDays(days[lastGain].date, days[days.length - 1].date) : 0;
  const isRecent = days.length && diffDays(days[days.length - 1].date, today) < WINDOW_DAYS;
  const plateau = verdict === 'same' && isRecent && stalled >= PLATEAU_SESSIONS && stalledDays >= PLATEAU_DAYS
    ? { sessions: stalled, days: stalledDays, weeks: Math.max(2, Math.round(stalledDays / 7)), since: days[lastGain].date } : null;
  const newBest = days.length >= 2 && scored[scored.length - 1].score > 0 && lastGain === days.length - 1;
  return {
    verdict, pct, metric, windowDays: WINDOW_DAYS, recent, prior,
    threeMonths: { verdict: m3.verdict, pct: m3.pct }, allTime,
    needMore: ps >= MIN_SESSIONS ? Math.max(0, MIN_SESSIONS - rs) : 0,    // more days to log in the recent window (only when there is a baseline to compare with)
    needHistory: ps < MIN_SESSIONS,                                       // the earlier 4 weeks are too thin: nothing a person can log today fixes that
    plateau, newBest,
  };
}

/**
 * The one-line answer for the top of History, from the per-lift verdicts: the middle (median) change, and how many lifts are up, the same or down.
 * @param list  the output of summarize()
 * @returns { status:'up'|'same'|'down'|'unknown', pct, lifts, up, same, down, unknown, windowDays, plateau:{id,name,weeks,sessions}|null, periods:{ '3m', all } } (4 weeks at the top level)
 */
function overviewOf(list) {
  const stuck = (list || []).filter((x) => x.progress && x.progress.plateau).sort((a, b) => b.progress.plateau.days - a.progress.plateau.days)[0];
  const head = (pick) => {
    const rated = (list || []).map((x) => (x.progress ? pick(x.progress) : null)).filter((p) => p && p.verdict !== 'unknown');
    const count = (v) => rated.filter((p) => p.verdict === v).length;
    const base = { lifts: rated.length, up: count('up'), same: count('same'), down: count('down'), unknown: (list || []).length - rated.length };
    if (!rated.length) return { ...base, status: 'unknown', pct: null };
    const pct = r1(median(rated.map((p) => p.pct)));
    return { ...base, status: pct > CHANGE_PCT ? 'up' : pct < -CHANGE_PCT ? 'down' : 'same', pct };
  };
  return {
    ...head((p) => p), windowDays: WINDOW_DAYS,
    plateau: stuck ? { id: stuck.id, name: stuck.name, mode: stuck.mode, weeks: stuck.progress.plateau.weeks, sessions: stuck.progress.plateau.sessions } : null,
    periods: { '3m': { ...head((p) => p.threeMonths), windowDays: QUARTER_DAYS }, all: { ...head((p) => p.allTime), windowDays: 0 } },   // the same headline for 3 months and since you started
  };
}

/**
 * @param rows  LiftEntry-like objects { exerciseId, name, mode, hands, date, sets:[{reps, weightKg, totalKg}], volumeKg, muscles, cat }
 * @returns exercises, most recently trained first: { id, name, mode, hands, cat, muscles, sessions, lastDate, last:{ topKg, reps, totalKg },
 *          best:{ topKg, date, est1RM }, change:{ kg, since }|null, progress:{ verdict, pct, recent, prior, plateau, newBest, ... },
 *          series:[{ date, topKg, totalKg, volumeKg, reps, bestReps, score }] (oldest first, at most 40) }
 * @param opts.today  'YYYY-MM-DD' the person's today (windows are counted back from it); defaults to the newest logged day
 */
function summarize(rows, { maxSeries = 40, today = null } = {}) {
  const by = new Map();
  const lastDateOf = (a) => (a.length ? a[a.length - 1].date : '1970-01-01');
  const sorted = [...(rows || [])].filter((e) => e && e.exerciseId && e.date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const e of sorted) {
    const mode = MODES.includes(e.mode) ? e.mode : 'total';
    const g = by.get(e.exerciseId) || { id: e.exerciseId, name: e.name || e.exerciseId, mode, hands: num(e.hands), cat: e.cat || '', muscles: e.muscles || [], list: [] };
    g.name = e.name || g.name; g.mode = mode; g.hands = num(e.hands); if (e.muscles && e.muscles.length) g.muscles = e.muscles;   // the newest entry says what the exercise is now
    g.list.push(e);
    by.set(e.exerciseId, g);
  }
  const out = [];
  for (const g of by.values()) {
    const series = g.list.map((e) => ({ date: e.date, topKg: dayTop(e), totalKg: r1(Math.max(0, ...(e.sets || []).map((s) => num(s.totalKg)))), volumeKg: Math.round(num(e.volumeKg)), reps: dayReps(e), bestReps: dayBestReps(e) }));
    const lastE = g.list[g.list.length - 1];
    const progress = progressOf(g, today || lastDateOf(sorted), series);   // also adds series[].score
    let best = null;
    for (const e of g.list) {
      const top = dayTop(e);
      const rm = Math.max(0, ...(e.sets || []).map((s) => est1RM(s.totalKg || s.weightKg, s.reps)));
      if (!best || better(g.mode, top, best.topKg) || (top === best.topKg && rm > best.est1RM)) best = { topKg: top, date: e.date, est1RM: rm };
      else if (rm > best.est1RM && top === best.topKg) best = { ...best, est1RM: rm };
    }
    let change = null;
    if (series.length >= 2) {
      const a = series[0], b = series[series.length - 1];
      change = { kg: r1(b.topKg - a.topKg), since: a.date };
    }
    out.push({
      id: g.id, name: g.name, mode: g.mode, hands: g.hands, cat: g.cat, muscles: g.muscles, sessions: g.list.length, lastDate: lastE.date,
      last: { topKg: dayTop(lastE), reps: dayReps(lastE), totalKg: series[series.length - 1].totalKg },
      best, change, progress, series: series.slice(-maxSeries),
    });
  }
  return out.sort((a, b) => (a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : b.sessions - a.sessions));
}

module.exports = { summarize, overviewOf, est1RM, dayTop, MODES, WINDOW_DAYS, MIN_SESSIONS, CHANGE_PCT };
