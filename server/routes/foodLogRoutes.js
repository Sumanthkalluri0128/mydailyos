const express = require('express');
const Food = require('../models/Food');
const FoodLog = require('../models/FoodLog');
const { requireAuth } = require('../middleware/auth');
const { wrap, HttpError } = require('../lib/http');
const { createOnce } = require('../lib/idempotent');
const v = require('../lib/validate');
const { pickRepeat, applyEdits } = require('../lib/repeatMeal');
const { chaiNutrition, weeklyChai } = require('../lib/chaiCounter');
const { catalogueFoods } = require('../lib/foodCache');
const { addDays, todayUtc } = require('../lib/dates');
const Profile = require('../models/Profile');
const { eventExtraMap } = require('../lib/eventExtra');
const DayMark = require('../models/DayMark');
const CoachState = require('../models/CoachState');
const { markCoachDirty } = require('../lib/coachDirty');
const { dayStatus, saveDayMark } = require('../lib/dayMarks');

const router = express.Router();
router.use(requireAuth);

const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const TRIGGERS = ['', 'stress', 'social', 'bored', 'late-night', 'hungry', 'celebration'];
const KEYS = ['calories', 'protein', 'carbohydrates', 'fat', 'fiber', 'sugar', 'sodium'];

const perServing = (f) => Object.fromEntries(KEYS.map((k) => [k, Number(f[k] || 0)]));
// Two decimals: 1.5 x 40.8 is stored as 61.2, not 61.199999999999996 (the screens round for display anyway; this keeps stored totals and day sums clean).
const r2 = (x) => Math.round(x * 100) / 100;
const scale = (per, servings) => Object.fromEntries(KEYS.map((k) => [k, r2(Number(per[k] || 0) * servings)]));

router.get('/', wrap(async (req, res) => {
  const date = v.date(req.query.date);
  const [logs, quick] = await Promise.all([
    FoodLog.find({ userId: req.user.id, date }).sort({ createdAt: -1 }).lean(),
    Food.findOne({ userId: req.user.id, hidden: true, name: 'Quick add' }).select('_id').lean(),
  ]);
  // quick: true = an estimate ("eating out"), so the apps can offer "Correct the estimate" instead of the portion editor
  const qid = quick ? String(quick._id) : '';
  res.json({ success: true, logs: qid ? logs.map((l) => (String(l.foodId && l.foodId._id ? l.foodId._id : l.foodId) === qid ? { ...l, quick: true } : l)) : logs });
}));

// The "Day complete" tick. PUT sets the state (never toggles), so an offline replay or a retry changes nothing.
router.get('/day-complete', wrap(async (req, res) => {
  const date = v.date(req.query.date);
  const today = req.query.today ? v.date(req.query.today, 'today') : todayUtc();
  res.json({ success: true, ...(await dayStatus(req.user.id, date, today)) });
}));
router.put('/day-complete', wrap(async (req, res) => {
  const date = v.date(req.body?.date);
  if (date > addDays(todayUtc(), 2)) throw new HttpError(400, 'A day that far ahead cannot be complete yet');
  const complete = v.bool(req.body?.complete, 'complete');
  await saveDayMark(DayMark, req.user.id, date, complete);
  await markCoachDirty(CoachState, req.user.id);
  res.json({ success: true, date, complete });
}));

router.get('/summary', wrap(async (req, res) => {
  const date = v.date(req.query.date);
  const logs = await FoodLog.find({ userId: req.user.id, date }).lean();
  const summary = { calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, meals: { breakfast: 0, lunch: 0, dinner: 0, snacks: 0 } };
  for (const l of logs) {
    const n = l.nutritionTotal || {};
    for (const k of KEYS) summary[k] += Number(n[k] || 0);
    if (summary.meals[l.mealType] !== undefined) summary.meals[l.mealType] += Number(n.calories || 0);
  }
  // today's festival / trip / diet-break room, so every screen that reads this summary can widen the budget the same way
  const prof = await Profile.findOne({ userId: req.user.id }).lean();
  summary.eventExtra = (await eventExtraMap(req.user.id, [date], prof))[date] || 0;
  res.json({ success: true, summary });
}));

// Eating out / "I don't have the exact food": log an estimate. Optionally give a range (e.g. 600–900 kcal) — the midpoint is
// logged and the range is kept in the note. Uses one hidden placeholder food per person so every log still points at a food.
router.post('/quick', wrap(async (req, res) => {
  const uid = req.user.id;
  const date = v.date(req.body?.date);
  const mealType = v.oneOf(req.body?.mealType, 'mealType', MEALS);
  const name = v.string(req.body?.name, 'name', { max: 80, required: true });
  const num = (key, opts = {}) => v.number(req.body?.[key], key, { min: 0, max: 10000, required: false, def: 0, ...opts });
  const low = num('caloriesLow'), high = num('caloriesHigh');
  let calories = num('calories', { required: false, def: 0 });
  if (!calories && low && high) calories = Math.round((low + high) / 2);
  if (!(calories > 0)) throw new HttpError(400, 'Enter an estimated calorie amount');
  if ((low || high) && !(low <= calories && calories <= (high || calories))) throw new HttpError(400, 'The estimate must sit inside the range');
  // Optional safety buffer (0–30%): restaurant food hides oil and big portions, so estimates tend to be low.
  const pad = v.number(req.body?.padPct, 'padPct', { min: 0, max: 30, required: false, def: 0 });
  if (pad > 0) calories = Math.round(calories * (1 + pad / 100));
  const total = { calories, protein: num('protein'), carbohydrates: num('carbohydrates'), fat: num('fat'), fiber: num('fiber'), sugar: num('sugar'), sodium: num('sodium') };

  let base = await Food.findOne({ userId: uid, hidden: true, name: 'Quick add' }).select('_id').lean();
  if (!base) base = await Food.create({ userId: uid, hidden: true, name: 'Quick add', servingSize: 1, servingUnit: 'serving', calories: 0, units: [{ label: 'serving', quantity: 1 }], notes: 'Placeholder for estimated entries' });
  const note = (low && high ? `Estimate ${Math.round(low)}–${Math.round(high)} kcal` : 'Estimate') + (pad > 0 ? ` +${Math.round(pad)}% buffer` : '');
  const { doc, duplicate } = await createOnce(FoodLog, uid, v.clientId(req.body?.clientId), {
    foodId: base._id, date, mealType, foodName: name, baseServingSize: 1, servingUnit: 'serving', consumedQuantity: 1, servings: 1,
    nutritionPerServing: total, nutritionTotal: total, notes: note, trigger: v.oneOf(req.body?.trigger, 'trigger', TRIGGERS, ''),
  });
  res.status(duplicate ? 200 : 201).json({ success: true, log: doc, duplicate });
}));

router.post('/', wrap(async (req, res) => {
  const date = v.date(req.body?.date);
  const mealType = v.oneOf(req.body?.mealType, 'mealType', MEALS);
  const quantity = v.number(req.body?.quantity, 'quantity', { min: 0.01, max: 100000, required: false, def: 1 });
  const clientId = v.clientId(req.body?.clientId);

  const food = await Food.findOne({
    _id: v.objectId(String(req.body?.foodId || ''), 'foodId'),
    $or: [{ userId: null }, { userId: { $exists: false } }, { userId: req.user.id }],
  }).lean();
  if (!food) throw new HttpError(404, 'Food not found');

  const servings = quantity / Number(food.servingSize || 1);
  const per = perServing(food);
  const { doc, duplicate } = await createOnce(FoodLog, req.user.id, clientId, {
    foodId: food._id, date, mealType, foodName: food.name, baseServingSize: food.servingSize, servingUnit: food.servingUnit,
    consumedQuantity: quantity, servings, nutritionPerServing: per, nutritionTotal: scale(per, servings),
    notes: v.string(req.body?.notes, 'notes', { max: 300 }),
    trigger: v.oneOf(req.body?.trigger, 'trigger', TRIGGERS, ''),
  });
  res.status(duplicate ? 200 : 201).json({ success: true, log: doc, duplicate });
}));

// Change the amount or meal of an existing entry (nutrition is recalculated from the stored snapshot).
router.patch('/:id', wrap(async (req, res) => {
  const log = await FoodLog.findOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  if (!log) throw new HttpError(404, 'Food log not found');
  if (req.body?.mealType !== undefined) log.mealType = v.oneOf(req.body.mealType, 'mealType', MEALS);
  if (req.body?.trigger !== undefined) log.trigger = v.oneOf(req.body.trigger, 'trigger', TRIGGERS, '');
  // "Make it fit": halve what was logged (nutrition is recalculated from the stored snapshot).
  if (req.body?.halve === true && req.body?.quantity === undefined) req.body.quantity = Math.max(0.01, Number(log.consumedQuantity) / 2);
  if (req.body?.quantity !== undefined) {
    const q = v.number(req.body.quantity, 'quantity', { min: 0.01, max: 100000 });
    log.consumedQuantity = q;
    log.servings = q / Number(log.baseServingSize || 1);
    log.nutritionTotal = scale(log.nutritionPerServing || {}, log.servings);
  }
  // Move it to another day (forgot to log yesterday, logged on the wrong day) and edit the note.
  if (req.body?.date !== undefined) {
    const date = v.date(req.body.date, 'date');
    if (date > addDays(todayUtc(), 2)) throw new HttpError(400, 'Food cannot be logged for a day that far ahead');
    log.date = date;
  }
  if (req.body?.notes !== undefined) log.notes = v.string(req.body.notes, 'notes', { max: 300 });
  // A quick-add estimate ("eating out") can be corrected: its name and its numbers. A real food's numbers come from the food and are never edited here.
  const wantsNumbers = KEYS.some((k) => req.body?.[k] !== undefined) || req.body?.foodName !== undefined;
  if (wantsNumbers) {
    const base = await Food.findOne({ _id: log.foodId, userId: req.user.id, hidden: true, name: 'Quick add' }).select('_id').lean();
    if (!base) throw new HttpError(400, 'Only a quick-add estimate can be edited this way. Change the amount instead.');
    if (req.body.foodName !== undefined) log.foodName = v.string(req.body.foodName, 'foodName', { max: 80, required: true });
    const total = { ...(log.nutritionPerServing || {}) };
    for (const k of KEYS) if (req.body[k] !== undefined) total[k] = v.number(req.body[k], k, { min: 0, max: 10000 });
    if (!(Number(total.calories) > 0)) throw new HttpError(400, 'Enter an estimated calorie amount');
    // The note written at logging time ("Estimate 600–900 kcal +10% buffer") describes the OLD number: once the calories are corrected it would sit next to a figure
    // it no longer matches, so it is replaced. A note the person wrote themselves is never touched.
    const was = Number(log.nutritionPerServing?.calories) || 0;
    if (req.body.notes === undefined && /^Estimate\b/.test(String(log.notes || '')) && Math.round(Number(total.calories)) !== Math.round(was)) log.notes = `Corrected estimate (was ${Math.round(was)} kcal)`;
    log.nutritionPerServing = total; log.nutritionTotal = scale(total, log.servings || 1);
    log.markModified('nutritionPerServing'); log.markModified('nutritionTotal');
  }
  await log.save();
  res.json({ success: true, log: wantsNumbers ? { ...log.toObject(), quick: true } : log });
}));

// Preview for "Copy yesterday's lunch" / "Same as last time": nothing is saved here.
router.get('/repeat', wrap(async (req, res) => {
  const meal = v.oneOf(req.query.meal, 'meal', MEALS);
  const today = v.date(req.query.date, 'date');
  const mode = v.oneOf(req.query.mode, 'mode', ['yesterday', 'last'], 'last');
  const logs = await FoodLog.find({ userId: req.user.id, mealType: meal, date: { $gte: addDays(today, -60), $lt: today } })
    .select('date mealType foodId foodName consumedQuantity servingUnit nutritionTotal').lean();
  const pick = pickRepeat(logs, { meal, today, mode });
  res.json({ success: true, found: !!pick, date: pick?.date || null, kcal: pick?.kcal || 0,
    entries: (pick?.entries || []).map((l) => ({ _id: l._id, foodId: l.foodId, foodName: l.foodName, quantity: l.consumedQuantity, servingUnit: l.servingUnit, calories: Math.round(l.nutritionTotal?.calories || 0) })) });
}));

// Add several foods in one go (multi-select from search, parsed text, or a repeat preview). Each item may carry its own clientId so a retry never doubles.
router.post('/bulk', wrap(async (req, res) => {
  const date = v.date(req.body?.date);
  const mealType = v.oneOf(req.body?.mealType, 'mealType', MEALS);
  const raw = Array.isArray(req.body?.items) ? req.body.items.slice(0, 40) : [];
  if (!raw.length) throw new HttpError(400, 'Choose at least one food');
  const ids = raw.map((i) => v.objectId(String(i?.foodId || ''), 'foodId'));
  const foods = await Food.find({ _id: { $in: ids }, $or: [{ userId: null }, { userId: { $exists: false } }, { userId: req.user.id }] }).lean();
  const byId = new Map(foods.map((f) => [String(f._id), f]));
  const source = req.body?.source === 'voice' ? 'voice' : '';
  const firstVoice = source === 'voice' && !(await FoodLog.exists({ userId: req.user.id, source: 'voice' }));
  const logs = [];
  const base = v.string(req.body?.clientId, 'clientId', { max: 60 }) || `bulk-${Date.now()}`;
  for (let n = 0; n < raw.length; n += 1) {
    const food = byId.get(String(raw[n].foodId));
    if (!food) throw new HttpError(404, 'One of the foods was not found');
    const quantity = v.number(raw[n].quantity, 'quantity', { min: 0.01, max: 100000, required: false, def: Number(food.servingSize) || 1 });
    const servings = quantity / Number(food.servingSize || 1);
    const per = perServing(food);
    const { doc } = await createOnce(FoodLog, req.user.id, `${base}-${n}`, {
      foodId: food._id, date, mealType, foodName: food.name, baseServingSize: food.servingSize, servingUnit: food.servingUnit,
      consumedQuantity: quantity, servings, nutritionPerServing: per, nutritionTotal: scale(per, servings), notes: '', source,
    });
    logs.push(doc);
  }
  res.status(201).json({ success: true, logs, sticker: firstVoice ? 'voice' : null });
}));

// Chai / coffee counter: calories come from the catalogue's milk and sugar, the parts are stored for the weekly note.
router.post('/chai', wrap(async (req, res) => {
  const uid = req.user.id;
  const date = v.date(req.body?.date);
  const mealType = v.oneOf(req.body?.mealType, 'mealType', MEALS, 'snacks');
  const calc = chaiNutrition({ ...req.body, drink: req.body?.drink === 'coffee' ? 'coffee' : 'tea' }, await catalogueFoods(Food));
  if (!calc.ok) throw new HttpError(400, calc.message);
  const total = { calories: calc.kcal, protein: 0, carbohydrates: 0, fat: 0, fiber: 0, sugar: calc.sugarG, sodium: 0 };
  let base = await Food.findOne({ userId: uid, hidden: true, name: 'Quick add' }).select('_id').lean();
  if (!base) base = await Food.create({ userId: uid, hidden: true, name: 'Quick add', servingSize: 1, servingUnit: 'serving', calories: 0, units: [{ label: 'serving', quantity: 1 }], notes: 'Placeholder for estimated entries' });
  const { doc, duplicate } = await createOnce(FoodLog, uid, v.clientId(req.body?.clientId), {
    foodId: base._id, date, mealType, foodName: calc.label, baseServingSize: 1, servingUnit: 'serving', consumedQuantity: 1, servings: 1,
    nutritionPerServing: total, nutritionTotal: total, notes: 'Chai counter',
    chai: { cups: calc.cups, sugarSpoons: calc.sugarSpoons, sugarKcal: calc.sugarKcal, milk: calc.milk, cupMl: calc.cupMl },
  });
  res.status(duplicate ? 200 : 201).json({ success: true, log: doc, calc, duplicate });
}));
router.get('/chai/preview', wrap(async (req, res) => {
  const calc = chaiNutrition({ cups: req.query.cups, sugarSpoons: req.query.sugarSpoons, milk: req.query.milk, cupSize: req.query.cupSize, drink: req.query.drink }, await catalogueFoods(Food));
  res.json({ success: true, calc });
}));
router.get('/chai/weekly', wrap(async (req, res) => {
  const end = v.date(req.query.end, 'end');
  const logs = await FoodLog.find({ userId: req.user.id, chai: { $exists: true }, date: { $gte: addDays(end, -6), $lte: end } }).select('date chai').lean();
  res.json({ success: true, ...weeklyChai(logs) });
}));

// Copy every entry (optionally one meal) from one day to another — "same breakfast as yesterday".
router.post('/copy', wrap(async (req, res) => {
  const from = v.date(req.body?.fromDate, 'fromDate');
  const to = v.date(req.body?.toDate, 'toDate');
  const filter = { userId: req.user.id, date: from };
  if (req.body?.mealType) filter.mealType = v.oneOf(req.body.mealType, 'mealType', MEALS);
  if (Array.isArray(req.body?.ids)) filter._id = { $in: req.body.ids.slice(0, 100).map((x) => v.objectId(String(x), 'id')) };
  // Copying a day onto itself would just double it (the copy keeps each entry's own meal), so it is refused.
  if (from === to) throw new HttpError(400, 'Choose a different day to copy into');
  const baseId = v.clientId(req.body?.clientId);
  // A stable order, so entry number N is the same entry on a replay (the replay id below is built from N).
  let source = (await FoodLog.find(filter).lean()).sort((a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || String(a._id).localeCompare(String(b._id)));
  if (!source.length) return res.json({ success: true, logs: [], skipped: 0 });
  // Quantities edited in the preview: nutrition is rescaled from the stored per-serving snapshot.
  source = applyEdits(source, req.body?.edits).map((l) => { const servings = l.consumedQuantity / Number(l.baseServingSize || 1); return { ...l, servings, nutritionTotal: scale(l.nutritionPerServing || {}, servings) }; });
  if (source.length > 100) throw new HttpError(400, 'Too many entries to copy at once');
  // Entries already copied to that day from the same source entry (a second tap, a retry whose first try did get through).
  const already = new Set((await FoodLog.find({ userId: req.user.id, date: to, copiedFrom: { $in: source.map((l) => l._id) } }).select('copiedFrom').lean()).map((l) => String(l.copiedFrom)));
  const logs = []; let skipped = 0; let created = 0;
  for (let i = 0; i < source.length; i += 1) {
    const { _id, createdAt, updatedAt, __v, clientId, copiedFrom, ...rest } = source[i];
    const cid = baseId ? `${baseId}:${i}` : undefined;
    if (cid) { // a replay of this same request: hand back what it created the first time
      const prior = await FoodLog.findOne({ userId: req.user.id, clientId: cid }).lean();
      if (prior) { logs.push(prior); continue; }
    }
    if (already.has(String(_id))) { skipped += 1; continue; }
    const { doc, duplicate } = await createOnce(FoodLog, req.user.id, cid, { ...rest, date: to, copiedFrom: _id });
    logs.push(doc);
    if (!duplicate) created += 1;
  }
  res.status(created ? 201 : 200).json({ success: true, logs, skipped });
}));

router.delete('/:id', wrap(async (req, res) => {
  await FoodLog.deleteOne({ _id: v.objectId(req.params.id), userId: req.user.id });
  res.json({ success: true });
}));

module.exports = router;
