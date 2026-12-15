// "Fresh start": the ONE place that knows about the reset day (Profile.analysisFrom, YYYY-MM-DD, '' = never reset).
// Logs dated before it stay in the database and still show in History, the Gym log, the lifts list, the weight chart and Export.
// Every ANALYSIS (targets, trend, coach, plan, streaks, XP, badges, predictions) reads its window through clampFrom / clampFilter /
// isBefore, so nothing hand-rolls the cutoff. test/analysisWindow.unit.test.js scans the code and fails when an analysis path skips it.
//
// Everything here is pure except windowFor / weightsFor (one small read each).

/** The reset day of a profile (or of a { analysisFrom } stub): 'YYYY-MM-DD' or ''. */
function analysisFromOf(profile) {
  const d = profile && profile.analysisFrom;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

/** max(from, analysisFrom). With no reset day the window is returned unchanged. */
function clampFrom(profile, from) {
  const af = analysisFromOf(profile);
  return af && (!from || af > from) ? af : from;
}

/** True when `date` is before the reset day, i.e. analysis must ignore it. Always false with no reset day. */
function isBefore(profile, date) {
  const af = analysisFromOf(profile);
  return !!af && !!date && String(date) < af;
}

/** Keeps only the rows on or after the reset day. `dateOf` reads the date of a row (default: row.date), or pass plain date strings with dateOf = (x) => x. */
function keepRows(profile, rows, dateOf = (r) => r && r.date) {
  const af = analysisFromOf(profile);
  return af ? (rows || []).filter((r) => !(String(dateOf(r) || '') < af)) : (rows || []);
}

/** A Mongo date condition ({ $gte, $lte, $gt, $lt, $in } or a plain date) with its lower end raised to the reset day. */
function clampRange(profile, range) {
  const af = analysisFromOf(profile);
  if (!af) return range;
  if (range == null) return { $gte: af };
  if (typeof range === 'string') return range >= af ? range : { $gte: af, $lt: af };   // a single day before the reset day matches nothing
  const out = { ...range };
  if (Array.isArray(out.$in)) out.$in = out.$in.filter((d) => String(d) >= af);
  if (out.$gt != null && out.$gt >= af) return out;
  delete out.$gt;
  if (out.$gte == null || out.$gte < af) out.$gte = af;
  return out;
}

/** A Mongo filter with its `date` condition clamped (added when it has none). Other keys are untouched. */
function clampFilter(profile, filter = {}) {
  if (!analysisFromOf(profile)) return filter;
  return { ...filter, date: clampRange(profile, filter.date) };
}

/** The { analysisFrom } stub for one person: a single small read, for code that has no profile loaded yet. */
async function windowFor(uid) {
  const Profile = require('../models/Profile');
  const p = await Profile.findOne({ userId: uid }).select('analysisFrom').lean();
  return { analysisFrom: analysisFromOf(p) };
}

/** Calibrated weigh-ins for ANALYSIS: ascending [{date, weightKg, readings}], none before the reset day (a weigh-in before it is never a measurement). */
async function weightsFor(uid, profile, filter = {}, opts = {}) {
  const { weightPoints } = require('./weightData');
  const win = profile && Object.prototype.hasOwnProperty.call(profile, 'analysisFrom') ? profile : await windowFor(uid);
  return weightPoints(uid, clampFilter(win, filter), opts);
}

/** Distinct logged days for ANALYSIS (streaks, comebacks): FoodLog dates on or after the reset day. */
async function foodDatesFor(uid, profile) {
  const FoodLog = require('../models/FoodLog');
  const win = profile && Object.prototype.hasOwnProperty.call(profile, 'analysisFrom') ? profile : await windowFor(uid);
  const af = analysisFromOf(win);
  return FoodLog.distinct('date', af ? { userId: uid, date: { $gte: af } } : { userId: uid });
}

module.exports = { analysisFromOf, clampFrom, isBefore, keepRows, clampRange, clampFilter, windowFor, weightsFor, foodDatesFor };
