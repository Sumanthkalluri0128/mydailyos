// ONE way to turn a day's numbers into that day's calorie budget on the server. Home (the website and the phone) builds it from
//   eaten, the workout's calories, the step calories, the minutes of logged workouts, and the festival / trip / diet-break room (eventExtra).
// The coach, the food routes, the assistant, the meal planner, the weight estimate and the journey all call THIS, so none of them can
// say "heavy day" while Home says "within budget". Pure (no database): the async helpers load the event room lazily.
const E = require('./energy');

const n = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

/**
 * A "day row" is any of the server's day shapes:
 *   history row   { calories, caloriesBurned (workout + steps), stepCalories, exerciseMinutes, overlapMinutes, eventExtra? }
 *   day summary   { calories, workoutCalories, stepCalories, exerciseMinutes, overlapMinutes, eventExtra? }
 *   activity sum  { workoutCalories, stepCalories, totalMinutes, overlapMinutes }
 * Returns the inputs dayBalance wants, never counting the step calories twice (caloriesBurned already holds them).
 */
function dayInputs(row = {}) {
  const r = row || {};
  const steps = Math.max(0, n(r.stepCalories));
  const workout = r.workoutCalories !== undefined && r.workoutCalories !== null
    ? Math.max(0, n(r.workoutCalories))
    : Math.max(0, n(r.caloriesBurned) - steps);
  const minutes = E.overlapMinutesOf(r);   // only workouts whose calories come from the clock can hold the same walking as the steps (energy.stepOverlapKcal)
  return { eaten: Math.max(0, n(r.calories !== undefined ? r.calories : r.eaten)), workout, steps, workoutMinutes: minutes };
}

/** The whole dayBalance result for one day. `extra` = the day's event room; when omitted the row's own `eventExtra` is used. */
function budgetForDay(profile, row, extra) {
  const room = extra !== undefined && extra !== null ? extra : (row && row.eventExtra);
  return E.dayBalance(profile, { ...dayInputs(row), extra: Math.max(0, n(room)) });
}

/** Just the number. */
const budgetOfRow = (profile, row, extra) => budgetForDay(profile, row, extra).budget;

/** Loads the person's event room for these dates (lazy: keeps this file free of the database for pure callers and tests). */
async function eventExtraFor(uid, profile, dates) {
  return require('./eventExtra').eventExtraMap(uid, dates, profile);
}

/** Copies the event room onto each history row as `eventExtra`, so every consumer of the rows judges the day by the same budget. */
async function attachEventExtra(uid, profile, days) {
  const map = await eventExtraFor(uid, profile, days.map((d) => d.date));
  for (const d of days) d.eventExtra = map[d.date] || 0;
  return map;
}

/** budget for one date of one person (loads the room itself). */
async function budgetForDate(uid, profile, row, date) {
  const room = (await eventExtraFor(uid, profile, [date]))[date] || 0;
  return budgetForDay(profile, row, room);
}

module.exports = { dayInputs, budgetForDay, budgetOfRow, eventExtraFor, attachEventExtra, budgetForDate };
