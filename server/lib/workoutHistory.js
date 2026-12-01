// Finished workouts as History shows them, rebuilt from what the SERVER keeps, so a workout done on the phone (or in another browser, or
// before the browser's storage was cleared) still shows up on every screen. Pure (no database): unit-tested in test/workoutHistory.unit.test.js.
//
// One workout can be spread over three kinds of rows, all tied together by the id the app gave the workout (`id`):
//   LiftEntry         sessionId = id                      one row per weighted exercise: sets, what the weight means, muscles
//   BodyPlanSession   clientId  = `wp-${id}`              Smart-program workouts: every exercise (also unweighted), minutes, feel, note
//   ActivityLog       clientId  = `bp-wp-${id}` (Smart, counted by the server), `wp-${id}` (classic, web), `ws-${id}` (classic, phone)
const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const text = (x, max) => String(x == null ? '' : x).trim().slice(0, max);

/** The workout id behind an activity-log / body-plan client id ('' when it is not a workout's). */
function idFromClientId(clientId) {
  const c = String(clientId || '');
  const m = /^(?:bp-wp-|wp-|ws-|bp-)(.+)$/.exec(c);
  if (!m || /^skip-/.test(m[1])) return '';
  return m[1];
}

function setOf(s) {
  return { r: num(s.reps) || num(s.seconds), w: num(s.weightKg), tk: s.totalKg != null ? num(s.totalKg) : num(s.weightKg), done: true, ...(num(s.seconds) > 0 && !num(s.reps) ? { timed: true } : {}) };
}

/**
 * @param lifts    LiftEntry-like rows
 * @param sessions BodyPlanSession-like rows (skipped ones are ignored)
 * @param logs     ActivityLog-like rows (only the ones that belong to a workout are used)
 * @returns workouts, newest first: { id, date, title, minutes, kcal, feel, notes, source, exercises: [{ id, name, muscles, cat, mode, hands, timed, sets:[{ r, w, tk, done }] }] }
 *          The shape is the one the web app keeps for its own finished workouts, so History shows both the same way.
 */
function buildWorkouts({ lifts = [], sessions = [], logs = [] } = {}) {
  const by = new Map();
  const get = (id, date) => {
    let w = by.get(id);
    if (!w) { w = { id, date, title: '', minutes: 0, kcal: 0, feel: '', notes: '', source: 'server', exercises: [], _ids: new Set() }; by.set(id, w); }
    return w;
  };

  // 1. body-plan sessions: the fullest record (all exercises, minutes, how it felt)
  for (const s of sessions) {
    if (!s || s.status === 'skipped') continue;
    const id = idFromClientId(s.clientId) || `bp:${s._id || s.date + s.title}`;
    const w = get(id, s.date);
    w.smart = true;                                   // saved by the Smart program: deleting it is DELETE /api/body-plan/session
    w.title = text(s.title, 80) || w.title; w.minutes = num(s.minutes) || w.minutes; w.feel = s.feel || w.feel; w.notes = text(s.notes, 300) || w.notes;
    for (const e of s.exercises || []) {
      const sets = (e.sets || []).map(setOf).filter((x) => x.r > 0);
      if (!sets.length || w._ids.has(e.id)) continue;
      w._ids.add(e.id);
      w.exercises.push({ id: e.id, name: text(e.name, 120) || e.id, slot: e.slot || '', muscles: [], cat: '', mode: (e.sets[0] && e.sets[0].mode) || '', timed: sets.every((x) => x.timed), sets });
    }
  }

  // 2. lifts: every weighted exercise of ANY workout (this is what a classic-plan or phone workout leaves besides its calorie entry), and they carry the muscles
  for (const l of lifts) {
    if (!l || !l.sessionId || !l.date) continue;
    const w = get(l.sessionId, l.date);
    if (!w.title) w.title = text(l.title, 80);
    const sets = (l.sets || []).map(setOf).filter((x) => x.r > 0);
    const known = w.exercises.find((e) => e.id === l.exerciseId);
    if (known) {            // the body-plan row has it already: add what only the lift knows (muscles, what the weight meant)
      known.muscles = (l.muscles || []).slice(); known.cat = l.cat || known.cat; known.mode = l.mode || known.mode; if (l.hands) known.hands = l.hands;
      known.sets = sets.length ? sets : known.sets;      // the lift row has what each set moved in all (tk)
      continue;
    }
    if (!sets.length) continue;
    w._ids.add(l.exerciseId);
    w.exercises.push({ id: l.exerciseId, name: text(l.name, 120) || l.exerciseId, cat: l.cat || '', muscles: (l.muscles || []).slice(), mode: l.mode || '', ...(l.hands ? { hands: l.hands } : {}), timed: !!l.timed, sets });
  }

  // 3. calorie entries tell the minutes and kcal; a classic workout with nothing else still counts as a workout
  for (const a of logs) {
    const id = idFromClientId(a && a.clientId);
    if (!id) continue;
    let w = by.get(id);
    if (!w) { if (!/^(wp-|ws-)/.test(String(a.clientId))) continue; w = get(id, a.date); w.title = text(String(a.notes || a.activityName || 'Workout').replace(/\s*\(Workout Plans\)\s*$/, ''), 80); }
    if (/^(wp-|ws-)/.test(String(a.clientId))) w.logClientId = a.clientId;   // a classic workout's own calorie entry (the web's is wp-, the phone's ws-)
    w.kcal = Math.round(num(a.caloriesBurned)) || w.kcal;
    if (!w.minutes) w.minutes = Math.round(num(a.durationMinutes));
  }

  return [...by.values()].map((w) => { const { _ids, ...rest } = w; return { ...rest, title: rest.title || 'Workout' }; })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

module.exports = { buildWorkouts, idFromClientId };
