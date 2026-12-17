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
