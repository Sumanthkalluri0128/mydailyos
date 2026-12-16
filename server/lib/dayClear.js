// Making room for a one-day plan ("Fix my day", "Healthy day") without doubling the day.
//
// The same rule /api/meal-plans/auto uses, in one place:
//   * a meal that is eaten (a plan row marked logged, or a plan row paired with a log) is fixed: never touched, never re-planned
//   * a meal with a locked row is kept exactly as it is (every pending row in it, locked or not)
//   * every other PENDING row (not logged, not locked) of a meal that is about to be planned is removed first, whoever made it
//     (Plan my week, by hand, an earlier Fix my day / Healthy day), so the new meal replaces it instead of sitting beside it
// Pure functions first (tested without a database), then one thin database wrapper.
const { reconcile } = require('./dayView');

const n0 = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/**
 * @param rows  MealPlan rows of ONE date (lean)
 * @param logs  FoodLog rows of that date (lean; used only to pair plan rows with what was eaten)
 * @returns { pending, locked: Set(meal), done: Set(meal), lockedTotals: { calories, protein } }
 *   done    meals that hold an eaten plan row (logged, or paired with a log)
 *   locked  meals where a still-to-eat row is locked
 *   lockedTotals  the stored kcal / protein of the pending rows in locked meals (they stay on the day, so they come off its budget)
 */
function daySlots(rows = [], logs = []) {
  const rec = reconcile(rows, logs);
  const done = new Set(rec.done.map((p) => p.mealType));
  const locked = new Set(rec.pending.filter((p) => p.locked).map((p) => p.mealType));
  const lockedTotals = { calories: 0, protein: 0 };
  for (const p of rec.pending) if (locked.has(p.mealType)) { lockedTotals.calories += n0(p.calories); lockedTotals.protein += n0(p.protein); }
  return { pending: rec.pending, locked, done, lockedTotals };
}

/** Meals that may not receive new rows: eaten or locked. */
const protectedMeals = (slots) => new Set([...slots.done, ...slots.locked]);

/**
 * Ids of the rows to remove before inserting `meals`:
 *   every pending, unlocked row of those meals, plus (`also`) pending, unlocked rows the caller always replaced before
 *   (rescue rows, "Healthy day" rows). Rows of a protected meal are never listed.
 */
function clearableIds(slots, meals, also = () => false) {
  const want = new Set(meals);
  const keep = protectedMeals(slots);
  return slots.pending
    .filter((p) => !p.locked && !keep.has(p.mealType) && (want.has(p.mealType) || also(p)))
    .map((p) => p._id);
}

/** Load the day (plan rows + logs) as slots. */
async function loadDaySlots({ MealPlan, FoodLog }, uid, date) {
  const [rows, logs] = await Promise.all([
    MealPlan.find({ userId: uid, date }).lean(),
    FoodLog.find({ userId: uid, date }).select('date mealType foodId').lean(),
  ]);
  return daySlots(rows, logs);
}

/** Remove the clearable rows. The filter repeats logged/locked so a row that changed since it was read is still safe. */
async function clearForPlan({ MealPlan }, uid, slots, meals, also) {
  const ids = clearableIds(slots, meals, also);
  if (!ids.length) return 0;
  const r = await MealPlan.deleteMany({ userId: uid, _id: { $in: ids }, logged: false, locked: { $ne: true } });
  return r && typeof r.deletedCount === 'number' ? r.deletedCount : ids.length;
}

/**
 * The one step both day-plan routes end with: drop rows for protected (eaten / locked) meals, clear the pending rows of the
 * meals that remain, insert the new rows. Returns { items, skippedMeals }.
 */
async function placeDayRows({ MealPlan }, uid, slots, rows, also) {
  const keep = protectedMeals(slots);
  const fresh = rows.filter((r) => !keep.has(r.mealType));
  await clearForPlan({ MealPlan }, uid, slots, [...new Set(fresh.map((r) => r.mealType))], also);
  const items = fresh.length ? await MealPlan.insertMany(fresh) : [];
  return { items, skippedMeals: [...new Set(rows.filter((r) => keep.has(r.mealType)).map((r) => r.mealType))] };
}

module.exports = { daySlots, protectedMeals, clearableIds, loadDaySlots, clearForPlan, placeDayRows };
