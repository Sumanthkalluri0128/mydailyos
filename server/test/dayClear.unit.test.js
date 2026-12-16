// "Stop meal plans from doubling" (v89). No database needed: the rule is pure (lib/dayClear.js, lib/planTemplate.js), and the one step both
// day-plan routes end with (placeDayRows) runs here against a tiny in-memory stand-in for the MealPlan model.
// The same scenarios run end to end against a real MongoDB in dayDoubling.integration.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { daySlots, protectedMeals, clearableIds, loadDaySlots, placeDayRows } = require('../lib/dayClear');
const { rowsFromTemplate, slotsForApply } = require('../lib/planTemplate');

const UID = 'u1', DATE = '2030-05-02';
let seq = 0;
const row = (o) => ({ _id: `p${++seq}`, userId: UID, date: DATE, mealType: 'lunch', foodId: 'f1', foodName: 'Dal', quantity: 1, calories: 150, protein: 8, logged: false, locked: false, auto: false, rescue: false, why: '', ...o });
const log = (o) => ({ _id: `l${++seq}`, userId: UID, date: DATE, mealType: 'lunch', foodId: 'f9', nutritionTotal: { calories: 300, protein: 10 }, ...o });

/** A small in-memory MealPlan / FoodLog: only the calls the helper makes (find by user + date, deleteMany by _id list + guards, insertMany). */
function store(plans = [], logs = []) {
  const rows = [...plans];
  const q = (list) => ({ lean: async () => list.map((x) => ({ ...x })), select() { return this; } });
  const MealPlan = {
    find: (f) => q(rows.filter((r) => r.userId === f.userId && (!f.date || r.date === f.date))),
    deleteMany: async (f) => {
      const ids = new Set(f._id.$in);
      const gone = rows.filter((r) => r.userId === f.userId && ids.has(r._id) && (f.logged === undefined || !!r.logged === f.logged) && (!f.locked || f.locked.$ne !== true || !r.locked));
      for (const g of gone) rows.splice(rows.indexOf(g), 1);
      return { deletedCount: gone.length };
    },
    insertMany: async (docs) => { const made = docs.map((d) => ({ ...d, _id: `p${++seq}`, logged: false, locked: !!d.locked })); rows.push(...made); return made; },
  };
  const FoodLog = { find: (f) => q(logs.filter((l) => l.userId === f.userId && l.date === f.date)) };
  return { rows, MealPlan, FoodLog, models: { MealPlan, FoodLog } };
}
const at = (st, meal) => st.rows.filter((r) => r.date === DATE && r.mealType === meal);
const names = (st, meal) => at(st, meal).map((r) => r.foodName).sort();
/** What a gentle day / Healthy day inserts: one new row per meal. */
const fresh = (meals, extra = {}) => meals.map((m) => ({ userId: UID, date: DATE, mealType: m, foodId: 'fN', foodName: `New ${m}`, quantity: 1, calories: 200, protein: 9, ...extra }));
const apply = async (st, meals, extra, also) => {
  const slots = await loadDaySlots(st.models, UID, DATE);
  return placeDayRows(st.models, UID, slots, fresh(meals, extra), also);
};
const ALL = ['breakfast', 'lunch', 'dinner', 'snacks'];

// ------------------------------------------------------------------------------------------------ the rule
test('daySlots: eaten (logged or paired with a log) and locked meals are protected; plain pending rows are not', () => {
  const rows = [
    row({ mealType: 'breakfast', logged: true, logId: 'l-b' }),            // eaten through "Log it"
    row({ mealType: 'lunch', locked: true }),                              // kept by the person
    row({ mealType: 'dinner' }),                                           // pending, free to replace
    row({ mealType: 'snacks', foodId: 'fS' }),                             // pending, but the same food was logged directly: counts as eaten
  ];
  const logs = [log({ _id: 'l-b', mealType: 'breakfast' }), log({ mealType: 'snacks', foodId: 'fS' })];
  const s = daySlots(rows, logs);
  assert.deepEqual([...protectedMeals(s)].sort(), ['breakfast', 'lunch', 'snacks']);
  assert.deepEqual([...s.locked], ['lunch']);
  assert.deepEqual(s.lockedTotals, { calories: 150, protein: 8 }, 'a kept meal stays on the day: its stored numbers, nothing invented');
});

test('clearableIds: pending unlocked rows of the wanted meals only; never a logged or locked meal, even for rows the caller always replaced', () => {
  const rows = [
    row({ mealType: 'breakfast', auto: true }),
    row({ mealType: 'lunch', locked: true }), row({ mealType: 'lunch' }),   // a locked meal keeps ALL its rows
    row({ mealType: 'dinner', rescue: true }),
    row({ mealType: 'snacks', logged: true, logId: 'x' }), row({ mealType: 'snacks', rescue: true }),
  ];
  const s = daySlots(rows, []);
  const ids = clearableIds(s, ['breakfast', 'lunch', 'snacks'], (p) => p.rescue);
  const meals = ids.map((id) => rows.find((r) => r._id === id).mealType).sort();
  assert.deepEqual(meals, ['breakfast', 'dinner'], 'breakfast (wanted) and dinner (an earlier gentle-day row); lunch is locked, snacks is eaten');
});

// ------------------------------------------------------------------------------------------------ gentle day / Healthy day end to end (in memory)
test('Plan my week, then Fix my day: one set of meals for that date', async () => {
  const st = store(ALL.flatMap((m) => [row({ mealType: m, auto: true, foodName: `Auto ${m} A` }), row({ mealType: m, auto: true, foodName: `Auto ${m} B` })]));
  const r = await apply(st, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.equal(r.items.length, 4);
  assert.equal(st.rows.filter((x) => x.date === DATE).length, 4, 'exactly the 4 new meals: no Plan my week row survives beside them');
  assert.ok(st.rows.every((x) => x.rescue === true));
});

test('Plan my week, then Healthy day: one set of meals for that date', async () => {
  const st = store(ALL.map((m) => row({ mealType: m, auto: true, foodName: `Auto ${m}` })));
  await apply(st, ALL, { why: 'Healthy day' }, (p) => p.why === 'Healthy day');
  assert.equal(st.rows.length, 4);
  assert.ok(st.rows.every((x) => x.why === 'Healthy day'));
});

test('hand-added meals, then Fix my day: the hand-added pending rows are replaced, not doubled', async () => {
  const st = store([row({ mealType: 'breakfast', foodName: 'My poha' }), row({ mealType: 'dinner', foodName: 'My khichdi' }), row({ mealType: 'dinner', foodName: 'My raita' })]);
  await apply(st, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.deepEqual(names(st, 'breakfast'), ['New breakfast']);
  assert.deepEqual(names(st, 'dinner'), ['New dinner']);
  assert.equal(st.rows.length, 4);
});

test('running Fix my day or Healthy day twice leaves one set, not two', async () => {
  const a = store();
  await apply(a, ALL, { rescue: true }, (p) => !!p.rescue); await apply(a, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.equal(a.rows.length, 4);
  const b = store();
  await apply(b, ALL, { why: 'Healthy day' }, (p) => p.why === 'Healthy day'); await apply(b, ALL, { why: 'Healthy day' }, (p) => p.why === 'Healthy day');
  assert.equal(b.rows.length, 4);
});

test('logged rows survive and keep their slot: nothing is added to an eaten meal', async () => {
  const eaten = row({ mealType: 'breakfast', logged: true, logId: 'l-b', foodName: 'Eaten poha' });
  const direct = row({ mealType: 'snacks', foodId: 'fS', foodName: 'Logged directly' });   // pending row whose food was logged by hand
  const st = store([eaten, direct, row({ mealType: 'lunch', auto: true })], [log({ _id: 'l-b', mealType: 'breakfast' }), log({ mealType: 'snacks', foodId: 'fS' })]);
  const r = await apply(st, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.deepEqual(r.skippedMeals.sort(), ['breakfast', 'snacks']);
  assert.deepEqual(names(st, 'breakfast'), ['Eaten poha']);
  assert.deepEqual(names(st, 'snacks'), ['Logged directly']);
  assert.deepEqual(names(st, 'lunch'), ['New lunch']);
  assert.deepEqual(names(st, 'dinner'), ['New dinner']);
});

test('locked rows survive and keep their slot, even when a gentle-day row is locked and the day is planned again', async () => {
  const st = store([
    row({ mealType: 'lunch', locked: true, foodName: 'Locked dal' }), row({ mealType: 'lunch', foodName: 'Added after the lock' }),
    row({ mealType: 'dinner', locked: true, rescue: true, foodName: 'Locked gentle dinner' }),
    row({ mealType: 'breakfast', auto: true }),
  ]);
  const r = await apply(st, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.deepEqual(r.skippedMeals.sort(), ['dinner', 'lunch']);
  assert.deepEqual(names(st, 'lunch'), ['Added after the lock', 'Locked dal'], 'a locked meal is kept as a whole, like Plan my week');
  assert.deepEqual(names(st, 'dinner'), ['Locked gentle dinner'], 'a locked row is not removed even though it is an old gentle-day row');
  assert.deepEqual(names(st, 'breakfast'), ['New breakfast']);
});

test('other dates are never touched', async () => {
  const other = row({ date: '2030-05-03', mealType: 'lunch', auto: true, foodName: 'Next day' });
  const st = store([other, row({ mealType: 'lunch', auto: true })]);
  await apply(st, ['lunch'], { rescue: true }, (p) => !!p.rescue);
  assert.ok(st.rows.includes(other));
});

test('a day where every meal is kept changes nothing and inserts nothing', async () => {
  const st = store(ALL.map((m) => row({ mealType: m, locked: true, foodName: `Locked ${m}` })));
  const r = await apply(st, ALL, { rescue: true }, (p) => !!p.rescue);
  assert.equal(r.items.length, 0);
  assert.equal(st.rows.length, 4);
});

// ------------------------------------------------------------------------------------------------ templates
const D = (n) => `2030-06-${String(n).padStart(2, '0')}`;
const items = [
  { offset: 0, mealType: 'breakfast', foodId: 'a', foodName: 'T poha', quantity: 1, servingUnit: 'plate', calories: 250, protein: 6, fiber: 2 },
  { offset: 0, mealType: 'lunch', foodId: 'b', foodName: 'T dal', quantity: 1, servingUnit: 'katori', calories: 150, protein: 8, fiber: 4 },
  { offset: 1, mealType: 'lunch', foodId: 'c', foodName: 'T rajma', quantity: 1, servingUnit: 'katori', calories: 200, protein: 9, fiber: 7 },
];
/** The route's three steps on a plain array: read the slots, delete what slotsForApply says, build the rows, add them. */
function applyTemplate(existing, { replace }) {
  const { taken, deleteIds } = slotsForApply(existing, { replace });
  const kept = existing.filter((e) => !deleteIds.includes(e._id));
  const planned = rowsFromTemplate(items, { from: D(1), today: D(1), taken, replace: false });
  return { after: [...kept, ...planned.rows.map((r, i) => ({ ...r, _id: `n${seq++}${i}`, logged: false }))], added: planned.rows.length };
}
const slotRows = (rows, date, meal) => rows.filter((r) => r.date === date && r.mealType === meal);

test('template: applying it twice adds nothing the second time (replace:false)', () => {
  const first = applyTemplate([], { replace: false });
  assert.equal(first.added, 3);
  const second = applyTemplate(first.after, { replace: false });
  assert.equal(second.added, 0);
  assert.equal(second.after.length, 3);
});

test('template replace:true twice gives the same week, not a doubled one', () => {
  const first = applyTemplate([], { replace: true });
  const second = applyTemplate(first.after, { replace: true });
  assert.equal(second.after.length, 3);
});

test('template replace:true: a locked meal keeps its slot and no row is added beside it', () => {
  const locked = { _id: 'L', date: D(1), mealType: 'lunch', logged: false, locked: true };
  const pending = { _id: 'P', date: D(1), mealType: 'breakfast', logged: false, locked: false };
  const r = applyTemplate([locked, pending], { replace: true });
  assert.deepEqual(slotRows(r.after, D(1), 'lunch').map((x) => x._id), ['L'], 'only the locked row is in that slot');
  assert.equal(slotRows(r.after, D(1), 'breakfast').length, 1, 'the pending breakfast was replaced by the template one');
  assert.equal(slotRows(r.after, D(1), 'breakfast')[0]._id === 'P', false);
  assert.equal(slotRows(r.after, D(2), 'lunch').length, 1, 'other days are filled as usual');
});

test('template replace:true: a locked row next to a pending row in the same meal keeps the whole meal', () => {
  const rows = [{ _id: 'L', date: D(1), mealType: 'lunch', logged: false, locked: true }, { _id: 'X', date: D(1), mealType: 'lunch', logged: false, locked: false }];
  const r = applyTemplate(rows, { replace: true });
  assert.deepEqual(slotRows(r.after, D(1), 'lunch').map((x) => x._id).sort(), ['L', 'X']);
});

test('template replace:true: a meal with an eaten plan row keeps its slot as well (no row is added beside what was eaten)', () => {
  const eaten = { _id: 'E', date: D(1), mealType: 'lunch', logged: true, locked: false };
  const pend = { _id: 'P', date: D(1), mealType: 'lunch', logged: false, locked: false };
  const r = applyTemplate([eaten, pend], { replace: true });
  assert.deepEqual(slotRows(r.after, D(1), 'lunch').map((x) => x._id).sort(), ['E', 'P']);
});

test('template replace:false still fills only empty meal slots', () => {
  const r = applyTemplate([{ _id: 'P', date: D(1), mealType: 'lunch', logged: false, locked: false }], { replace: false });
  assert.equal(r.added, 2);
  assert.equal(slotRows(r.after, D(1), 'lunch').length, 1);
});
