// GENERATED from packages/shared/src/completeDay.js. Do not edit this copy: change the source, then run: node tools/syncShared.mjs
// What counts as a COMPLETE day of food logging. Half-logged days read as "ate little" and drag maintenance down, so maintenance and the
// weekly decision learn only from complete days. Pure (no storage, network or React): shared by the server, the web app and the phone
// (generated copies: edit packages/shared/src/completeDay.js, then run tools/syncShared.mjs).

const COMPLETE = { minMealTypes: 2, minShare: 0.6, settleDays: 14 };
const DAY_PATH = '/api/food-logs/day-complete';

const addDaysTo = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * @param day  {date, calories, mealTypes? (how many different meals have food), complete? (true / false = the person's tick, null = never touched)}
 * @param o.target     the calorie target
 * @param o.tickSince  the day the person first used the tick ('' = never). From that day on, a day without a tick is not complete.
 * Days without the tick from before that (or for people who never use it) need 2 meal types AND 60 % of the target.
 */
function isCompleteDay(day, o = {}) {
  const kcal = Number(day && day.calories) || 0;
  if (!(kcal > 0)) return false;                                   // a tick on an emptied day is not "ate nothing"
  if (day.complete === true) return true;
  if (day.complete === false) return false;
  if (o.tickSince && day.date >= o.tickSince) return false;
  if (day.mealTypes !== undefined && Number(day.mealTypes) < COMPLETE.minMealTypes) return false;
  return kcal >= COMPLETE.minShare * (Number(o.target) || 0);
}

/** The first day of a new fat-loss plan that counts: the 14 days before it are mostly water. '' = nothing to leave out. */
const countedFrom = (dietStart) => (/^\d{4}-\d{2}-\d{2}$/.test(String(dietStart || '')) ? addDaysTo(dietStart, COMPLETE.settleDays) : '');

/** A tick still waiting to sync, laid over the server's (or saved) answer. `ops` are the offline queue's entries (web or phone shape). */
function dayCompleteOverlay(status, ops, date) {
  let out = status;
  for (const op of ops || []) {
    if (!op || op.method !== 'PUT' || !String(op.path || op.url || '').endsWith(DAY_PATH)) continue;
    let body = op.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { continue; } }
    if (body && body.date === date) out = { ...(out || {}), complete: !!body.complete };
  }
  return out;
}

/** The line under the tick: how many more complete days are needed. '' while nothing is known. */
function dayCompleteHint(status, date, today) {
  if (!status || typeof status.needed !== 'number') return '';
  const n = status.needed;
  let text = n > 0 ? `${n} more complete day${n === 1 ? '' : 's'} needed to learn your maintenance.` : 'You have enough complete days to learn your maintenance.';
  if (status.countsFrom && status.countsFrom > today) text += ` Your new plan's first ${COMPLETE.settleDays} days are not counted (early loss is mostly water). Counting starts ${status.countsFrom}.`;
  if (status.complete && date === today) text += ' Today counts from tomorrow.';
  return text;
}

module.exports = { COMPLETE, DAY_PATH, isCompleteDay, countedFrom, dayCompleteOverlay, dayCompleteHint };
