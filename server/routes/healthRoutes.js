// Simple measurements: steps (auto-synced from the phone or typed), sleep, heart rate, blood pressure, glucose, body measurements.
const express = require('express');
const HealthLog = require('../models/HealthLog');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const { createOnce } = require('../lib/idempotent');
const { stepCalories, stepDistanceKm, weightOnOrBefore } = require('../lib/steps');
const v = require('../lib/validate');
const { weightPoints } = require('../lib/weightData');
const { measureTrends, TYPES: TREND_TYPES } = require('../lib/measurements');
const { BODY_TYPES, RANGES: BODY_RANGES } = require('../lib/bodyTape');
const { saveBodyReading } = require('../lib/tapeWrite');
const { addDays, todayUtc } = require('../lib/dates');
const CoachState = require('../models/CoachState');
const { markCoachDirty } = require('../lib/coachDirty');

const router = express.Router();
router.use(requireAuth);
const mongoose = require('mongoose');
const { parseCursor, applyCursor, pageSize, finishPage } = require('../lib/paginate');

const RANGES = {
  steps: [0, 200000], sleep: [0.1, 24], heartRate: [20, 250], bloodPressure: [50, 260], glucose: [20, 800],
  ...BODY_RANGES,   // every tape type and bodyFat: ONE range each, shared with the website and the phone (lib/bodyTape.js)
  oil: [0.25, 60], energy: [1, 5],
};
const { decideSteps, cleanMeasuredAt } = require('../lib/stepsMerge');
const ONE_PER_DAY = new Set(['steps', 'sleep', 'energy']); // re-saving the same day replaces the value (oil keeps every entry; measurements are one per day too, see lib/tapeWrite.js)

router.get('/', wrap(async (req, res) => {
  const type = v.oneOf(req.query.type, 'type', HealthLog.TYPES);
  const q = { userId: req.user.id, type };
  if (req.query.from || req.query.to) q.date = { $gte: v.date(req.query.from || '0000-01-01', 'from'), $lte: v.date(req.query.to || '9999-12-31', 'to') };
  const limit = pageSize(req.query.limit, 120, 1000);
  const cur = parseCursor(req.query.cursor); if (cur === false) throw new HttpError(400, 'cursor is not valid');
  const rows = await HealthLog.find(applyCursor(q, cur, mongoose.Types.ObjectId)).sort({ date: -1, _id: -1 }).limit(limit + 1).lean();
  const { page, hasMore, nextCursor } = finishPage(rows, limit);
  res.json({ success: true, logs: page, hasMore, nextCursor });
}));

// Waist / hips / chest / arm / thigh trends next to weight (last `days` days, default 90).
router.get('/measure-trends', wrap(async (req, res) => {
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 90, 7), 730);
  const to = req.query.today ? v.date(req.query.today, 'today') : todayUtc(); const from = addDays(to, -days);
  const [logs, weights] = await Promise.all([
    HealthLog.find({ userId: req.user.id, type: { $in: TREND_TYPES }, date: { $gte: from, $lte: to } }).select('type date value createdAt').lean(),
    weightPoints(req.user.id, { date: { $gte: from, $lte: to } }),
  ]);
  res.json({ success: true, from, to, ...measureTrends({ weights, logs: logs.map((l) => ({ ...l, at: l.createdAt && new Date(l.createdAt).toISOString() })) }) });
}));

// Every tape measurement and body fat, newest first (the Gym log reads its Body tab from here). ?from=&to= limit the days; default the last 2 years.
router.get('/body', wrap(async (req, res) => {
  const to = req.query.to ? v.date(req.query.to, 'to') : '9999-12-31';
  const from = req.query.from ? v.date(req.query.from, 'from') : addDays(todayUtc(), -730);
  const logs = await HealthLog.find({ userId: req.user.id, type: { $in: BODY_TYPES }, date: { $gte: from, $lte: to } }).select('type date value createdAt updatedAt').sort({ date: -1, createdAt: -1 }).limit(4000).lean();
  res.json({ success: true, logs });
}));

// Latest reading of every type (for the Health overview).
router.get('/latest', wrap(async (req, res) => {
  const rows = await HealthLog.aggregate([
    { $match: { userId: new (require('mongoose').Types.ObjectId)(String(req.user.id)) } },
    { $sort: { date: -1, createdAt: -1 } },
    { $group: { _id: '$type', log: { $first: '$$ROOT' } } },
  ]);
  res.json({ success: true, latest: Object.fromEntries(rows.map((r) => [r._id, r.log])) });
}));

// Steps for one day with the calories and distance they represent.
router.get('/steps/day', wrap(async (req, res) => {
  const date = v.date(req.query.date);
  const log = await HealthLog.findOne({ userId: req.user.id, type: 'steps', date }).lean();
  const steps = log ? log.value : 0;
  // the weight of THAT day (weigh-in on or before it), so an old day does not change when you weigh in later; null = no weight known yet
  const kcal = stepCalories(steps, await weightOnOrBefore(req.user.id, date));
  res.json({ success: true, steps, caloriesBurned: kcal, distanceKm: stepDistanceKm(steps), source: log?.source || null, updatedAt: log ? (log.measuredAt || log.updatedAt || log.createdAt || null) : null });
}));

router.post('/', wrap(async (req, res) => {
  const type = v.oneOf(req.body?.type, 'type', HealthLog.TYPES);
  const date = v.date(req.body?.date);
  const [lo, hi] = RANGES[type];
  let value = v.number(req.body?.value, 'value', { min: lo, max: hi });
  if (type === 'steps' || type === 'energy') value = Math.round(value);
  let value2 = null;
  if (type === 'bloodPressure') {
    value2 = v.number(req.body?.value2, 'diastolic', { min: 30, max: 160 });
    if (value2 >= value) throw new HttpError(400, 'Systolic (top) must be higher than diastolic (bottom)');
  }
  const source = v.oneOf(req.body?.source, 'source', ['manual', 'device'], 'manual');
  const base = { type, date, value, value2, source, time: v.time(req.body?.time), notes: v.string(req.body?.notes, 'notes', { max: 300 }) };
  const clientId = v.clientId(req.body?.clientId);

  if (BODY_TYPES.includes(type)) {
    // Tape measurements and body fat: one reading per day, updated in place (lib/tapeWrite.js).
    const saved = await saveBodyReading(HealthLog, req.user.id, { ...base, measuredAt: new Date(cleanMeasuredAt(req.body?.measuredAt)), clientId, onlyIfMissing: req.body?.onlyIfMissing === true });
    if (!saved) throw new HttpError(409, 'Could not save this reading right now. Try again.');
    if ((saved.created || saved.updated) && ['waist', 'neck', 'hips', 'bodyFat'].includes(type)) await markCoachDirty(CoachState, req.user.id);   // a new body measurement can change this week's decision
    const { status, log, ...rest } = saved;
    return res.status(status).json({ success: true, log, ...rest });
  }
  if (ONE_PER_DAY.has(type)) {
    // A reading imported from a device never overwrites one the person typed in themselves.
    if (source === 'device' && type === 'sleep') {
      const mine = await HealthLog.findOne({ userId: req.user.id, type, date, source: 'manual' }).lean();
      if (mine) return res.status(200).json({ success: true, log: mine, kept: 'manual' });
    }
    if (type === 'steps') {
      // see lib/stepsMerge.js: a device reading never overwrites a typed one with a lower number, and an older reading never overwrites a newer one
      const measuredAt = new Date(cleanMeasuredAt(req.body?.measuredAt));
      const existing = await HealthLog.findOne({ userId: req.user.id, type, date }).lean();
      const d = decideSteps(existing, { value, source, measuredAt });
      if (!d.write) return res.status(200).json({ success: true, log: existing, kept: d.reason });
      base.value = d.value; base.source = d.source; base.measuredAt = new Date(d.measuredAt || measuredAt);
    }
    const log = await HealthLog.findOneAndUpdate(
      { userId: req.user.id, type, date },
      { $set: base, $setOnInsert: { userId: req.user.id, ...(clientId ? { clientId } : {}) } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.status(201).json({ success: true, log });
  }
  const { doc, duplicate } = await createOnce(HealthLog, req.user.id, clientId, base);
  res.status(duplicate ? 200 : 201).json({ success: true, log: doc, duplicate });
}));

router.delete('/:id', wrap(async (req, res) => {
  const r = await HealthLog.deleteOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!r.deletedCount) throw new HttpError(404, 'Entry not found');
  res.json({ success: true });
}));

module.exports = router;
