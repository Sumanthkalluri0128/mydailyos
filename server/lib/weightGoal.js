// Goal weight and weekly pace are stored ONCE: profile.goals.targetWeightKg and profile.goals.weeklyPaceKg.
// The North Star plan keeps only its own record (start, date, focus ...) and reads the two numbers from goals.
const { markForecastStale } = require('./coachDirty');
const { paceOf } = require('./energy');
const isKg = (x) => (Number(x) > 0 ? Number(x) : null);

/** profile.plan with targetKg / paceKg filled in from goals. A plan with no goal weight is not active. */
function planOf(profile) {
  const raw = profile?.plan || {};
  const plan = typeof raw.toObject === 'function' ? raw.toObject() : raw;
  const targetKg = isKg(profile?.goals?.targetWeightKg);
  return { ...plan, targetKg, paceKg: paceOf(profile, Number(profile?.goals?.weeklyPaceKg) || 0.5), active: !!plan.active && !!targetKg };
}

/** Side effects of a goals $set: clearing the goal weight also turns the plan off. */
function withGoalEffects(set) {
  if ('goals.targetWeightKg' in set && !set['goals.targetWeightKg']) set['plan.active'] = false;
  return set;
}

/** Records whether a newly set goal weight is a loss or a gain from today's weight. */
function withTargetDirection(set, currentKg) {
  const t = isKg(set['goals.targetWeightKg']), w = isKg(currentKg);
  if (t && w) set['goals.targetDirection'] = t < w - 0.4 ? 'lose' : t > w + 0.4 ? 'gain' : '';
  return set;
}

/** A weight goal on the Goals page has no number of its own: it shows the profile's goal weight. */
const goalsWithTarget = (goals, profile) => (goals || []).map((g) => (g.metric === 'weight' ? { ...g, target: isKg(profile?.goals?.targetWeightKg) } : g));

/** Did the coach set the plan pace after the person's last pace edit? Only then is the old plan copy the newer one. */
function coachPaceIsNewer(profile, changelog) {
  const coach = (changelog || []).filter((c) => c && !c.undone && (c.action === 'RAISE_PACE' || c.action === 'EASE_PACE')).map((c) => c.date).sort().pop();
  if (!coach) return false;
  const own = (profile.targetHistory || []).filter((h) => h.key === 'weeklyPaceKg').map((h) => h.date).sort().pop();
  return !own || coach >= own;
}

/** What to change for one stored profile that still has plan.targetKg / plan.paceKg. Pure. */
function migrationFor(profile, { changelog = [], today }) {
  const plan = profile.plan || {}, goals = profile.goals || {};
  const set = {}, history = [];
  const note = (key, label, from, to) => history.push({ date: today, key, label, from, to, reason: 'merged' });
  const target = isKg(goals.targetWeightKg);
  if (isKg(plan.targetKg) && Number(plan.targetKg) !== target) note('targetWeightKg', 'Goal weight', Number(plan.targetKg), target);
  if (!target && plan.active) set['plan.active'] = false;
  const old = Number(plan.paceKg), pace = Number(goals.weeklyPaceKg) || 0.5;
  if (old > 0 && plan.active && target && old !== pace) {
    if (goals.calorieMode === 'manual' && coachPaceIsNewer(profile, changelog)) {
      set['goals.weeklyPaceKg'] = Math.min(1, Math.max(0.1, old));
      note('weeklyPaceKg', 'Weekly pace', pace, set['goals.weeklyPaceKg']);
    } else note('weeklyPaceKg', 'Weekly pace', old, pace);
  }
  const update = { $unset: { 'plan.targetKg': '', 'plan.paceKg': '' } };
  if (Object.keys(set).length) update.$set = set;
  if (history.length) update.$push = { targetHistory: { $each: history, $slice: -50 } };
  return update;
}

/** Runs at boot. Safe to run again: a migrated profile no longer matches. Uses the raw collection (the old fields are gone from the schema). */
async function migrateWeightGoals({ Profile, CoachState, today = new Date().toISOString().slice(0, 10) }) {
  const stale = { $or: [{ 'plan.targetKg': { $exists: true } }, { 'plan.paceKg': { $exists: true } }] };
  let count = 0;
  for await (const p of Profile.collection.find(stale)) {
    const cs = await CoachState.findOne({ userId: p.userId }).select('changelog').lean();
    const update = migrationFor(p, { changelog: cs?.changelog, today });
    await Profile.collection.updateOne({ _id: p._id }, update);
    if (update.$set?.['goals.weeklyPaceKg']) await markForecastStale(CoachState, p.userId);
    count += 1;
  }
  return count;
}

module.exports = { planOf, withGoalEffects, withTargetDirection, goalsWithTarget, migrationFor, migrateWeightGoals };
