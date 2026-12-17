// Keeps the dated planner in step with the active plan (rules: lib/activePlan.reconcileItems).
const CustomPlanSet = require('../models/CustomPlanSet');
const WorkoutPlanItem = require('../models/WorkoutPlanItem');
const ActivityLog = require('../models/ActivityLog');
const FeatureFlag = require('../models/FeatureFlag');
const { activePlan, datedItems, reconcileItems, dismissKey } = require('./activePlan');
const { plannedDayEstimate } = require('./energy');
const { matchItems, MAX_ITEMS_PER_PERSON } = require('./workoutPlanner');
const { evaluate } = require('./flags');
const { createOnce } = require('./idempotent');
const { addDays } = require('./dates');

async function smartProgram(userId, email, today) {
  const flag = await FeatureFlag.findOne({ key: 'smart-program' }).lean();
  if (flag && !evaluate(flag, { id: String(userId), email })) return null;
  const { plan } = await require('../routes/bodyPlanRoutes').build(userId, '', undefined, today);
  return plan.ready ? plan.training.program : null;
}

const running = new Map();   // one sync per person at a time (web and phone often ask together)
async function run(user, today) {
  const uid = user.id;
  const set = await CustomPlanSet.findOne({ userId: uid }).lean();
  const source = (set && set.source) || 'auto';
  let program = null;
  if (source !== 'classic') { try { program = await smartProgram(uid, user.email, today); } catch (e) { return; } }   // never swap plans because of a passing error
  const plan = activePlan({ source, plans: (set && set.plans) || [], program });
  const desired = datedItems({ plan, today, plannedDayEstimate });
  const rows = await WorkoutPlanItem.find({ userId: uid, date: { $gte: today } }).lean();
  const logs = await ActivityLog.find({ userId: uid, date: { $gte: today } }).select('date category durationMinutes').lean();
  const matched = matchItems(rows.map((i) => ({ id: i._id, date: i.date, kind: i.kind, minutes: i.minutes, status: i.status })), logs);
  const existing = rows.map((i) => ({ ...i, planSource: i.planSource || '', done: matched.has(String(i._id)) }));
  const { create, remove } = reconcileItems({ existing, desired, today, dismissed: (set && set.dismissed) || [] });
  if (remove.length) await WorkoutPlanItem.deleteMany({ userId: uid, _id: { $in: remove.map((i) => i._id) } });
  if (!create.length || (await WorkoutPlanItem.countDocuments({ userId: uid })) + create.length > MAX_ITEMS_PER_PERSON) return;
  for (const item of create) await createOnce(WorkoutPlanItem, uid, `plan:${item.planSource}:${item.date}`, item);
}

/** Never throws: the planner and the plan choice must work even when this cannot. */
function syncPlanItems(user, today) {
  const key = String(user.id);
  const next = (running.get(key) || Promise.resolve()).then(() => run(user, today)).catch((e) => console.error('planSync:', e.message));
  running.set(key, next);
  return next.finally(() => { if (running.get(key) === next) running.delete(key); });
}

/** The person deleted or changed a generated item: remember, so it is not made again. */
async function dismiss(userId, item) {
  if (!item || !item.planSource) return;
  const cutoff = addDays(item.date, -60);
  const doc = (await CustomPlanSet.findOne({ userId })) || new CustomPlanSet({ userId });
  doc.dismissed = [...new Set([...(doc.dismissed || []), dismissKey(item.planSource, item.date)])].filter((k) => k.split('|')[1] >= cutoff).slice(-200);
  await doc.save();
}

module.exports = { syncPlanItems, dismiss };
