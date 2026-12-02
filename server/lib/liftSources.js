// Progress should see EVERY lift you logged, however you logged it. Three places hold sets on the server:
//   LiftEntry         a finished workout from the Workout tab (web or phone), one row per exercise, with what the weight means
//   BodyPlanSession   a Smart-program workout (older ones may exist only here)
//   ActivityLog       an exercise you added on its own: the phone's Gym log and the web Exercise logger (source 'gymlog'), sets = reps x weight
// This turns the last two into LiftEntry-like rows, joins them to the SAME lift by exercise id or name, and drops anything a LiftEntry
// already says for the same lift on the same day (so one workout is never counted twice). Pure (no database): test/liftSources.unit.test.js.
const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const slug = (s) => norm(s).replace(/ /g, '-');
const WORKOUT_LOG = /^(bp-wp-|wp-|ws-|bp-)/;     // calorie entries of a workout that LiftEntry already holds

/** name -> the lift it belongs to ({ id, mode, hands, cat, muscles }), learned from the rows that DO know their lift. */
function nameIndex(rows) {
  const m = new Map();
  for (const r of rows || []) {
    if (!r || !r.exerciseId || !r.name) continue;
    m.set(norm(r.name), { id: r.exerciseId, name: r.name, mode: r.mode || 'total', hands: num(r.hands), cat: r.cat || '', muscles: r.muscles || [] });
  }
  return m;
}

/** What one typed weight moved in all, for the lift's mode (a dumbbell lift: both hands; body weight: you + extra; assist: you minus the help). */
function totalFor(mode, hands, kg, bodyKg) {
  const k = Math.max(0, num(kg)), body = Math.max(0, num(bodyKg));
  if (mode === 'each') return k * Math.max(1, hands || 2);
  if (mode === 'bw') return body > 0 ? body + k : k;
  if (mode === 'assist') return body > 0 ? Math.max(0, body - k) : 0;     // without a body weight an assisted set cannot be scored
  return k;
}

const toRow = (base, sets, known, bodyKg) => {
  const mode = known ? known.mode : 'total', hands = known ? known.hands : 0;
  const rows = sets.filter((s) => num(s.reps) > 0).map((s) => ({ reps: num(s.reps), weightKg: num(s.weightKg), totalKg: Math.round(totalFor(mode, hands, s.weightKg, bodyKg) * 100) / 100 }));
  if (!rows.length) return null;
  const topKg = mode === 'assist' ? Math.min(...rows.map((s) => s.weightKg)) : Math.max(...rows.map((s) => s.weightKg));
  return { ...base, mode, hands, cat: known ? known.cat : base.cat || '', muscles: known ? known.muscles : [], sets: rows, topKg, volumeKg: Math.round(rows.reduce((n, s) => n + s.totalKg * s.reps, 0)) };
};

/**
 * @param o.lifts     LiftEntry-like rows (already with canonical exerciseId)
 * @param o.sessions  BodyPlanSession-like rows { date, status, exercises:[{ id, name, sets:[{ reps, weightKg, mode, totalKg }] }] }  (ids already canonical)
 * @param o.logs      ActivityLog-like rows { clientId, date, activityName, category, weightKg (body), source, sets:[{ reps, weightKg }] }
 * @returns the lifts plus the extra rows, oldest to newest does not matter (summarize sorts). Each extra row carries `source`.
 */
function mergeLiftSources({ lifts = [], sessions = [], logs = [] } = {}) {
  const have = new Set(lifts.map((l) => `${l.exerciseId}|${l.date}`));
  const idx = nameIndex(lifts);
  const out = lifts.map((l) => ({ ...l, source: l.source || 'workout' }));
  const add = (row) => { if (!row) return; const key = `${row.exerciseId}|${row.date}`; if (have.has(key)) return; have.add(key); out.push(row); };

  for (const s of sessions) {                                   // 1. Smart-program sessions
    if (!s || !s.date || s.status === 'skipped') continue;
    for (const e of s.exercises || []) {
      if (!e || e.done === false || !e.id || !(e.sets || []).length) continue;
      const first = e.sets[0] || {};
      const known = { id: e.id, mode: first.mode || (idx.get(norm(e.name)) || {}).mode || 'total', hands: num((idx.get(norm(e.name)) || {}).hands) || (first.mode === 'each' ? 2 : 0), cat: (idx.get(norm(e.name)) || {}).cat || '', muscles: (idx.get(norm(e.name)) || {}).muscles || [] };
      const sets = e.sets.map((x) => ({ reps: x.reps, weightKg: x.weightKg, totalKg: x.totalKg }));
      const row = toRow({ exerciseId: e.id, name: e.name || e.id, date: s.date, source: 'plan' }, sets, known, 0);
      if (row) { row.sets = row.sets.map((r, i) => ({ ...r, totalKg: num(sets[i].totalKg) > 0 ? num(sets[i].totalKg) : r.totalKg })); add(row); }
    }
  }

  for (const a of logs) {                                       // 2. exercises added on their own
    if (!a || !a.date || WORKOUT_LOG.test(String(a.clientId || '')) || !Array.isArray(a.sets) || !a.sets.length || !a.activityName) continue;
    if (!a.sets.some((x) => num(x.weightKg) > 0 || num(x.reps) > 0)) continue;
    const known = idx.get(norm(a.activityName));
    const id = known ? known.id : `log:${slug(a.activityName)}`;
    const row = toRow({ exerciseId: id, name: known ? known.name : a.activityName, date: a.date, source: 'log', cat: String(a.category || '').toLowerCase() }, a.sets, known || { mode: 'total', hands: 0, cat: '', muscles: [] }, a.weightKg);
    // a typed weight of 0 on an exercise we know nothing about is a body-weight move: judged by reps
    if (row && !known && row.sets.every((x) => x.weightKg === 0)) row.mode = 'bw';
    add(row);
  }
  return out;
}

module.exports = { mergeLiftSources, nameIndex, norm, totalFor };
