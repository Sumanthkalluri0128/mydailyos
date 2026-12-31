// What a calorie offer REALLY does. The plan (energy.expectedEnergy) applies the near-goal easing, the safe pace cap and the floor again
// after a change is saved, so an offer is never worked out by arithmetic alone: the change is put on a copy of the profile, the plan is
// run on it, and that result is what gets offered. The apply route (routes/coachRoutes.applyChange) uses the same two functions.
const E = require('./energy');
const { planOf } = require('./weightGoal');

const TOLERANCE_KCAL = 30;
// The way each kind of suggestion must move the target. Only needed for suggestions saved before `deltaKcal` was stored.
const DIRECTION = { TOO_FAST_RAISE: 1, PROTECT_MUSCLE: 1, LADDER_RAISE: 1, DRIFT_DOWN: 1, EASE_PACE: 1, LADDER_CUT: -1, GAIN_TOO_FAST: -1, DRIFT_UP: -1, RAISE_PACE: -1 };

/** The goal fields a 'pace' or 'calorie' change writes into the profile. */
function goalSetFor(profile, a) {
  const set = a.type === 'pace' ? { 'goals.weeklyPaceKg': Number(a.weeklyPaceKg) } : { 'goals.calorieMode': 'manual', 'goals.calorieTarget': Math.round(Number(a.calorieTarget)) };
  // The goal plan's pace and the calorie pace must tell the same story, or the progress corridor and the calorie target disagree.
  const pk = Number(a.planPaceKg) > 0 ? Number(a.planPaceKg) : a.type === 'pace' ? Number(a.weeklyPaceKg) : 0;
  if (planOf(profile).active && pk > 0) set['goals.weeklyPaceKg'] = pk;
  return set;
}

/** The calorie target the person would see after this change. null when there is no plan. */
function targetAfter(profile, a) {
  const plain = typeof profile.toObject === 'function' ? profile.toObject() : profile;
  const goals = { ...(plain.goals || {}) };
  for (const [path, value] of Object.entries(goalSetFor(plain, a))) goals[path.slice('goals.'.length)] = value;
  const e = E.expectedEnergy({ ...plain, goals });
  return e ? e.calorieTarget : null;
}

const delivers = (moved, delta) => Math.sign(moved) === Math.sign(delta) && Math.abs(moved - delta) <= TOLERANCE_KCAL;

/**
 * The offer for a change the message describes as `deltaKcal`: the same change with the REAL resulting target, or null when the plan would
 * not move that way by that much (then say so and show no button).
 */
function checkedOffer(profile, apply, deltaKcal) {
  const e = profile ? E.expectedEnergy(profile) : null;
  if (!e) return null;
  const after = targetAfter(profile, apply);
  if (!delivers(after - e.calorieTarget, deltaKcal)) return null;
  return { ...apply, calorieTarget: after, deltaKcal: Math.round(deltaKcal) };
}

/** Is a saved suggestion still true for the profile as it is now? (Weight, activity and settings move after it was made.) */
function stillTrue(profile, apply, action) {
  if (!apply || (apply.type !== 'pace' && apply.type !== 'calorie')) return true;
  const e = E.expectedEnergy(profile);
  if (!e) return false;
  const after = targetAfter(profile, apply);
  if (Math.abs(after - Number(apply.calorieTarget)) > TOLERANCE_KCAL) return false;
  const moved = after - e.calorieTarget;
  if (Number(apply.deltaKcal)) return delivers(moved, Number(apply.deltaKcal));
  return moved !== 0 && (!DIRECTION[action] || Math.sign(moved) === DIRECTION[action]);
}

module.exports = { TOLERANCE_KCAL, goalSetFor, targetAfter, checkedOffer, stillTrue };
