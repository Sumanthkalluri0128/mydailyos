// Turns a finished workout (sets per exercise) into ActivityLog rows. Pure: no database.
const { estimateBurn, sessionKcal } = require('./energy');
const SECONDS_PER_SET = 90; // a set plus its rest, used only when the person did not give a duration

const cleanSets = (raw) => (Array.isArray(raw) ? raw : []).slice(0, 40)
  .map((s) => ({ reps: Math.round(Number(s?.reps)), weightKg: Math.max(0, Number(s?.weightKg) || 0) }))
  .filter((s) => s.reps >= 1 && s.reps <= 1000 && s.weightKg <= 1000);

/** Calories of one exercise's log row (see buildLogs). */
function kcalOf(i, sets, met, weightKg, minutes) {
  if (!(Number(weightKg) > 0)) return 0;
  if (!sets.length) return estimateBurn(met, weightKg, minutes);
  const extra = Number(i.durationMinutes) > 0 ? minutes : 0;                       // time the person gave; a duration worked out from the sets is already inside the model
  return sessionKcal({ sets: sets.map((x) => ({ cat: i.category, name: i.activityName, unit: 'reps', reps: x.reps })), kg: weightKg, countedMinutes: extra }) || 0;
}

/**
 * items: [{activityId, activityName, category, met, durationMinutes?, sets}]
 * Returns log rows. Duration is the given one, else ~90 s a set (at least 1 minute).
 * Calories: an exercise with sets goes through the ONE shared model (energy.sessionKcal: the sets with their rest, plus only a light MET 2 for any extra time you gave);
 * a timed activity with no sets (a 4-minute plank, a walk) is (MET - 1) x 3.5 x kg / 200 x minutes (energy.estimateBurn). No weight, no number (0): nothing is guessed here.
 */
function buildLogs({ userId, items, date, weightKg, label, clientId }) {
  return items.map((i, idx) => {
    const sets = cleanSets(i.sets);
    const minutes = Math.max(1, Math.round(Number(i.durationMinutes) || (sets.length * SECONDS_PER_SET) / 60));
    const met = Number(i.met) || 4;
    return {
      userId, activityId: i.activityId, date, activityName: i.activityName, category: i.category || 'Strength',
      durationMinutes: minutes, weightKg, met, caloriesBurned: kcalOf(i, sets, met, weightKg, minutes),
      sets, notes: label || '', clientId: clientId ? `${clientId}#${idx}` : undefined,
    };
  });
}

module.exports = { buildLogs, cleanSets, SECONDS_PER_SET };
