// The workout plans a person built themselves, and which plan is in use, shared by the web and the phone.
//   GET /api/custom-plans              -> { plans, source, plansAt, sourceAt }      (?for=phone: exercise ids in the phone's names)
//   PUT /api/custom-plans { plans?, source? }  -> the same; send only what changed. Plans are replaced as a whole; the server remembers which ids were deleted.
const express = require('express');
const CustomPlanSet = require('../models/CustomPlanSet');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const v = require('../lib/validate');
const { cleanPlans, cleanSource, forPhone, MAX_PLANS } = require('../lib/customPlans');

const { syncPlanItems } = require('../lib/planSync');

const router = express.Router();
router.use(requireAuth);

const MAX_REMOVED = 100;
const view = (doc, phone) => {
  const plans = (doc && doc.plans) || [];
  const source = doc ? doc.source : 'auto';
  return { success: true, plans: phone ? forPhone(plans) : plans, removed: (doc && doc.removed) || [], source, plansAt: (doc && doc.plansAt) || 0, sourceAt: (doc && doc.sourceAt) || 0 };
};

router.get('/', wrap(async (req, res) => {
  const doc = await CustomPlanSet.findOne({ userId: req.user.id }).lean();
  res.json(view(doc, req.query.for === 'phone'));
}));

// One plan at a time (the phone's builder). Saving one plan never touches the others, so a device with an old list cannot delete or overwrite them.
//   PUT    /api/custom-plans/:id { plan, base, today? }   base = the plan as this device last read it (null for a new one). 409 = changed elsewhere.
//   DELETE /api/custom-plans/:id
const same = (a, b) => JSON.stringify(cleanPlans([a])[0] || null) === JSON.stringify(cleanPlans([b])[0] || null);
const CHANGED = 'This plan was changed on another device. Open it again to see the latest version.';

async function saveAndSync(req, doc) {
  doc.markModified('plans');
  await doc.save();
  if (req.body && req.body.today !== undefined) {
    const today = v.date(req.body.today, 'today');
    if (Math.abs(Date.parse(today) - Date.now()) < 2 * 86400000) await syncPlanItems(req.user, today);
  }
}

router.put('/:id', wrap(async (req, res) => {
  const next = cleanPlans([(req.body || {}).plan])[0];
  if (!next || next.id !== req.params.id) throw new HttpError(400, 'Send the plan with the same id as the address');
  const uid = req.user.id;
  const doc = (await CustomPlanSet.findOne({ userId: uid })) || new CustomPlanSet({ userId: uid });
  const at = doc.plans.findIndex((p) => p.id === next.id);
  const base = req.body.base || null;
  if (at >= 0) {
    if (same(doc.plans[at], next)) return res.json(view(doc.toObject(), false));   // the same save sent twice
    if (!base || !same(doc.plans[at], base)) throw new HttpError(409, CHANGED);
    doc.plans[at] = next;
  } else {
    if (base || doc.removed.includes(next.id)) throw new HttpError(409, 'This plan was deleted on another device.');
    if (doc.plans.length >= MAX_PLANS) throw new HttpError(400, `At most ${MAX_PLANS} plans`);
    doc.plans.push(next);
  }
  doc.plansAt = Date.now();
  await saveAndSync(req, doc);
  res.json(view(doc.toObject(), false));
}));

router.delete('/:id', wrap(async (req, res) => {
  const doc = await CustomPlanSet.findOne({ userId: req.user.id });
  if (!doc) return res.json(view(null, false));
  const id = String(req.params.id);
  if (doc.plans.some((p) => p.id === id)) {
    doc.plans = doc.plans.filter((p) => p.id !== id);
    doc.removed = [...new Set([...doc.removed, id])].slice(-MAX_REMOVED);
    doc.plansAt = Date.now();
    if (doc.source === `custom:${id}`) { doc.source = 'auto'; doc.sourceAt = doc.plansAt; }
    await saveAndSync(req, doc);
  }
  res.json(view(doc.toObject(), false));
}));

router.put('/', wrap(async (req, res) => {
  const body = req.body || {};
  const hasPlans = Array.isArray(body.plans), hasSource = body.source !== undefined;
  if (!hasPlans && !hasSource) throw new HttpError(400, 'Nothing to save: send plans and/or source');
  const source = hasSource ? cleanSource(body.source) : '';
  if (hasSource && !source) throw new HttpError(400, 'source must be auto, classic or custom:<plan id>');
  if (hasPlans && body.plans.length > MAX_PLANS * 2) throw new HttpError(400, `At most ${MAX_PLANS} plans`);

  const uid = req.user.id;
  const doc = (await CustomPlanSet.findOne({ userId: uid })) || new CustomPlanSet({ userId: uid });
  const now = Date.now();
  if (hasPlans) {
    const next = cleanPlans(body.plans);
    const gone = doc.plans.map((p) => p.id).filter((id) => !next.some((p) => p.id === id));   // deleted here: remember, so a stale device does not bring them back
    doc.removed = [...new Set([...doc.removed, ...gone])].slice(-MAX_REMOVED);
    doc.plans = next; doc.plansAt = now;
  }
  if (hasSource) { doc.source = source; doc.sourceAt = now; }
  // a plan in use that no longer exists falls back to the automatic choice, so no device is left running nothing
  if (doc.source.startsWith('custom:') && !doc.plans.some((p) => `custom:${p.id}` === doc.source)) { doc.source = 'auto'; doc.sourceAt = now; }
  doc.markModified('plans');
  await doc.save();
  // a write queued offline can carry an old date: the planner is only touched for a date that really is "today" somewhere now
  if (body.today !== undefined) {
    const today = v.date(body.today, 'today');
    if (Math.abs(Date.parse(today) - Date.now()) < 2 * 86400000) await syncPlanItems(req.user, today);
  }
  res.json(view(doc.toObject(), req.query.for === 'phone'));
}));

module.exports = router;
