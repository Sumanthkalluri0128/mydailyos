// The calories of a finished Smart-plan workout, from the ONE shared model (energy.sessionKcal).
// The app sends the number it already showed (`sent`), so the summary, History and the server entry agree; an older app that sends nothing gets it worked out here from the sets.
// No default weight: with no known body weight and no number from the app there is no calorie entry (null), never a 70 kg guess.
const { sessionKcal } = require('./energy');

/** `exercises` as cleaned by the route: { id, name, done, sets: [{ reps, seconds }] }. */
function smartSessionKcal({ exercises = [], kg, minutes = 0, sent } = {}) {
  const n = Number(sent);
  if (sent !== undefined && sent !== null && sent !== '' && Number.isFinite(n) && n >= 0 && n <= 20000) return Math.round(n);
  const sets = (Array.isArray(exercises) ? exercises : []).filter((e) => e && e.done).flatMap((e) => (e.sets || []).map((x) => (x.seconds > 0
    ? { cat: '', name: e.name || e.id, unit: 'sec', reps: x.seconds }
    : { cat: '', name: e.name || e.id, unit: 'reps', reps: x.reps })));
  return sessionKcal({ sets, kg: Number(kg), countedMinutes: minutes });
}
module.exports = { smartSessionKcal };
