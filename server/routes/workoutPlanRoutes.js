// Workout planner: plan workouts for any day, a week or a month ahead, repeat a week, move or skip a day, and see what was done.
// Mirrors the meal planner (dated items, copy a week). A planned workout counts as done when the person's own exercise log covers it
// (Gym log, Workout tab, Exercise page, watch), or when they mark it done; nothing is logged twice and no calories are added by planning.
const express = require('express');
const WorkoutPlanItem = require('../models/WorkoutPlanItem');
const ActivityLog = require('../models/ActivityLog');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const { createOnce } = require('../lib/idempotent');
const { diffDays, addDays, todayUtc } = require('../lib/dates');
const v = require('../lib/validate');
const P = require('../lib/workoutPlanner');
const { syncPlanItems, dismiss } = require('../lib/planSync');
const CustomPlanSet = require('../models/CustomPlanSet');

const router = express.Router();
router.use(requireAuth);

const MAX_RANGE = 93;
const todayOf = (x) => (x ? v.date(x, 'today') : null);
// Plans can only be made for today and later (past days show what was logged). `today` is the person's own date; without it only days that are
// clearly over in every time zone are refused.
function assertNotPast(date, today) {
  const floor = today || addDays(todayUtc(), -1);
  if (date < floor) throw new HttpError(400, 'That day is over. Past days show what you logged and cannot be planned.');
}
function range(req) {
  const from = v.date(req.query.from, 'from'), to = v.date(req.query.to, 'to');
  if (from > to || diffDays(from, to) > MAX_RANGE) throw new HttpError(400, `Range must be 1–${MAX_RANGE} days`);
  return { from, to };
}
const present = (it, matched) => ({ _id: it._id, date: it.date, kind: it.kind, title: it.title, minutes: it.minutes, exercises: it.exercises || [], note: it.note || '', status: it.status, movedFrom: it.movedFrom || '', seriesId: it.seriesId || '', planSource: it.planSource || '', matched: !!matched, done: it.status === 'done' || !!matched });

async function guardCap(uid, adding) {
  if ((await WorkoutPlanItem.countDocuments({ userId: uid })) + adding > P.MAX_ITEMS_PER_PERSON) throw new HttpError(400, 'Your plan is full. Delete some old workouts first.');
}

router.get('/', wrap(async (req, res) => {
  const { from, to } = range(req);
  // ?today= asks for the planner to be brought in step with the active plan first (older apps do not send it)
  if (req.query.today) await syncPlanItems(req.user, v.date(req.query.today, 'today'));
  const items = await WorkoutPlanItem.find({ userId: req.user.id, date: { $gte: from, $lte: to } }).sort({ date: 1, createdAt: 1 }).lean();
  const logs = items.length ? await ActivityLog.find({ userId: req.user.id, date: { $gte: from, $lte: to } }).select('date category durationMinutes').lean() : [];
  const matched = P.matchItems(items.map((i) => ({ id: i._id, date: i.date, kind: i.kind, minutes: i.minutes, status: i.status })), logs);
  const out = items.map((i) => present(i, matched.has(String(i._id))));
  const days = {};
  for (const i of out) {
    const d = (days[i.date] = days[i.date] || { planned: 0, done: 0, skipped: 0, rest: 0 });
    if (i.kind === 'rest') d.rest += 1;
    else if (i.status === 'skipped') d.skipped += 1;
    else if (i.done) d.done += 1;
    else d.planned += 1;
  }
  const set = req.query.today ? await CustomPlanSet.findOne({ userId: req.user.id }).select('dismissed').lean() : null;
  res.json({ success: true, items: out, days, dismissed: (set && set.dismissed) || [] });
}));

// Add one workout. Same clientId twice (an offline replay or a double tap that carries an id) = one item. Without a clientId, the same day + kind +
// title as a workout the person already has returns that workout unchanged (done and skipped ones included) and says so: no error, no second row.
router.post('/', wrap(async (req, res) => {
  const uid = req.user.id;
  const date = v.date(req.body?.date, 'date');
  assertNotPast(date, todayOf(req.body?.today));
  const fields = P.cleanItem(req.body);
  const clientId = v.clientId(req.body?.clientId);
  if (clientId) {                                                   // the same request again: the add the person already made, so no notice
    const replay = await WorkoutPlanItem.findOne({ userId: uid, clientId });
    if (replay) return res.status(200).json({ success: true, alreadyInPlan: false, item: present(replay, false) });
  }
  const same = await WorkoutPlanItem.findOne({ userId: uid, date, kind: fields.kind, title: fields.title }).sort({ createdAt: 1 });
  if (same) return res.status(200).json({ success: true, alreadyInPlan: true, message: 'Already in your plan', item: present(same, false) });
  await guardCap(uid, 1);
  const { doc, duplicate } = await createOnce(WorkoutPlanItem, uid, clientId, { ...fields, date });
  res.status(duplicate ? 200 : 201).json({ success: true, alreadyInPlan: false, item: present(doc, false) });
}));

// Repeat a week: [{dow 1..7, kind, title, minutes, exercises}] for 1..12 weeks from the week of `from`. The same request twice adds nothing twice
// (same clientId), and a workout the person already has on a day (same day + kind + title, whoever made it) is not added again: `alreadyThere`
// counts those. Existing workouts are never changed, whatever their status.
router.post('/repeat', wrap(async (req, res) => {
  const uid = req.user.id;
  const from = v.date(req.body?.from, 'from');
  const today = todayOf(req.body?.today);
  const items = P.expandPattern({ pattern: req.body?.pattern, from, weeks: req.body?.weeks, today });
  const seriesId = v.clientId(req.body?.clientId) || `s-${Date.now().toString(36)}`;
  const cidOf = (it) => `${seriesId}:${it.date}:${it.slot}`;
  const dates = items.map((i) => i.date).sort();
  const have = new Set((await WorkoutPlanItem.find({ userId: uid, seriesId }).select('clientId').lean()).map((x) => x.clientId));
  const existing = items.length ? await WorkoutPlanItem.find({ userId: uid, date: { $gte: dates[0], $lte: dates[dates.length - 1] } }).select('date kind title').lean() : [];
  const { fresh } = P.newOnly(items, existing, (it) => have.has(cidOf(it)));
  if (fresh.length) await guardCap(uid, fresh.length);              // only what would really be added counts towards the cap
  let created = 0;
  for (const it of fresh) {
    const { slot, ...fields } = it;
    const { duplicate } = await createOnce(WorkoutPlanItem, uid, cidOf(it), { ...fields, seriesId });
    if (!duplicate) created += 1;
  }
  res.status(created ? 201 : 200).json({ success: true, created, alreadyThere: items.length - created, seriesId });
}));

// Copy one week's workouts onto another week. What is already there (same day + kind + title) is not added again.
router.post('/copy-week', wrap(async (req, res) => {
  const fromStart = v.date(req.body?.fromStart, 'fromStart'), toStart = v.date(req.body?.toStart, 'toStart');
  if (fromStart === toStart) throw new HttpError(400, 'Choose a different week to copy into');
  const uid = req.user.id, shift = diffDays(fromStart, toStart);
  const src = await WorkoutPlanItem.find({ userId: uid, date: { $gte: fromStart, $lte: addDays(fromStart, 6) } }).lean();
  const floor = todayOf(req.body?.today) || addDays(todayUtc(), -1);
  const wanted = src.map(({ _id, createdAt, updatedAt, __v, clientId, doneAt, planSource, ...rest }) => ({ ...rest, date: addDays(rest.date, shift), status: 'planned', movedFrom: '', seriesId: '' })).filter((d) => d.date >= floor);
  const have = await WorkoutPlanItem.find({ userId: uid, date: { $gte: toStart, $lte: addDays(toStart, 6) } }).select('date kind title').lean();
  const keyOf = (i) => `${i.date}|${i.kind}|${i.title}`;
  const taken = new Set(have.map(keyOf));
  const docs = wanted.filter((d) => !taken.has(keyOf(d)));
  await guardCap(uid, docs.length);
  if (docs.length) await WorkoutPlanItem.insertMany(docs);
  res.status(docs.length ? 201 : 200).json({ success: true, copied: docs.length, alreadyThere: wanted.length - docs.length, past: src.length - wanted.length });
}));

// Copy or move workouts onto one or many days at once: { ids: [..], dates: [..], mode: "copy" | "move", today }.
// Copy: every chosen workout is added to every chosen day (what is already there, same day + kind + title, is not added twice).
// Move: the workout goes to the first chosen day (kept as the same item, so "moved from" shows) and is copied to the others.
router.post('/transfer', wrap(async (req, res) => {
  const uid = req.user.id, today = todayOf(req.body?.today);
  const mode = v.oneOf(req.body?.mode || 'copy', 'mode', ['copy', 'move']);
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [], rawDates = Array.isArray(req.body?.dates) ? req.body.dates : [];
  if (!rawIds.length || rawIds.length > 50) throw new HttpError(400, 'Choose 1–50 workouts');
  if (!rawDates.length || rawDates.length > 62) throw new HttpError(400, 'Choose 1–62 days');
  const ids = [...new Set(rawIds.map((x) => String(v.objectId(x, 'id'))))];
  const dates = [...new Set(rawDates.map((d) => v.date(d, 'date')))].sort();
  for (const d of dates) assertNotPast(d, today);
  const src = await WorkoutPlanItem.find({ userId: uid, _id: { $in: ids } }).sort({ date: 1, createdAt: 1 });
  if (!src.length) throw new HttpError(404, 'Workouts not found');
  const lo = dates[0], hi = dates[dates.length - 1];
  const have = await WorkoutPlanItem.find({ userId: uid, date: { $gte: lo, $lte: hi } }).select('date kind title').lean();
  const keyOf = (i) => `${i.date}|${i.kind}|${i.title}`;
  const taken = new Set(have.map(keyOf));
  const docs = [], toMove = [];
  let skipped = 0;
  for (const it of src) {
    const targets = dates.filter((d) => d !== it.date);
    const open = targets.filter((d) => !taken.has(keyOf({ date: d, kind: it.kind, title: it.title })));
    skipped += targets.length - open.length;
    let rest = open;
    if (mode === 'move' && open.length) { toMove.push({ it, date: open[0] }); taken.add(keyOf({ date: open[0], kind: it.kind, title: it.title })); rest = open.slice(1); }
    for (const d of rest) {
      taken.add(keyOf({ date: d, kind: it.kind, title: it.title }));
      docs.push({ userId: uid, date: d, kind: it.kind, title: it.title, minutes: it.minutes, exercises: (it.exercises || []).map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, kg: e.kg })), note: it.note || '', status: 'planned', movedFrom: '', seriesId: '' });
    }
  }
  await guardCap(uid, docs.length);
  for (const { it, date } of toMove) { await dismiss(uid, it); it.planSource = ''; if (!it.movedFrom) it.movedFrom = it.date; it.date = date; await it.save(); }
  if (docs.length) await WorkoutPlanItem.insertMany(docs);
  res.status(docs.length || toMove.length ? 201 : 200).json({ success: true, copied: docs.length, moved: toMove.length, skipped });
}));

// Edit, move (change `date`) or set the status (planned / done / skipped).
router.patch('/:id', wrap(async (req, res) => {
  const item = await WorkoutPlanItem.findOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!item) throw new HttpError(404, 'Workout not found');
  const before = { planSource: item.planSource, date: item.date };
  const content = () => JSON.stringify([item.date, item.kind, item.title, item.minutes, item.note, (item.exercises || []).map((e) => [e.name, e.sets, e.reps, e.kg])]);
  const was = content();
  Object.assign(item, P.cleanItem(req.body, { partial: true }));
  if (req.body?.date !== undefined) {
    const date = v.date(req.body.date, 'date');
    if (date !== item.date) { assertNotPast(date, todayOf(req.body?.today)); if (!item.movedFrom) item.movedFrom = item.date; item.date = date; }
  }
  if (req.body?.status !== undefined) {
    const status = v.oneOf(req.body.status, 'status', ['planned', 'done', 'skipped']);
    item.status = status; item.doneAt = status === 'done' ? new Date() : null;
  }
  const changed = !!before.planSource && content() !== was;
  if (changed) item.planSource = '';
  await item.save();
  if (changed) await dismiss(req.user.id, before);
  res.json({ success: true, item: present(item, false) });
}));

router.delete('/series/:seriesId', wrap(async (req, res) => {
  const from = req.query.from ? v.date(req.query.from, 'from') : addDays(todayUtc(), -1);
  const r = await WorkoutPlanItem.deleteMany({ userId: req.user.id, seriesId: String(req.params.seriesId).slice(0, 80), date: { $gte: from } });
  res.json({ success: true, deleted: r.deletedCount });
}));

router.delete('/:id', wrap(async (req, res) => {
  const item = await WorkoutPlanItem.findOneAndDelete({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!item) throw new HttpError(404, 'Workout not found');
  await dismiss(req.user.id, item);
  res.json({ success: true });
}));

module.exports = router;
