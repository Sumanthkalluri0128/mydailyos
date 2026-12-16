// The "no duplicates in the workout planner" scenarios, written once and run twice:
//   workoutPlanDuplicates.unit.test.js         real router over HTTP, the WorkoutPlanItem model stubbed in memory (no MongoDB needed)
//   workoutPlanDuplicates.integration.test.js  the whole app against a real MongoDB
// Each scenario gets a harness `h`:
//   h.call(who, method, path, body) -> { status, ...json }     who = h.alice | h.bob | h.carol
//   h.plus(n) a date n days from today, h.today, h.fill(who, n, date) puts n workouts in someone's plan (to reach the cap)
// Scenarios use their own stretch of dates, so they do not disturb each other.
const assert = require('node:assert/strict');
const P = require('../../lib/workoutPlanner');

const API = '/api/workout-plan';
const addD = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dowOf = (d) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;      // Monday = 1
const keyOf = (i) => `${i.date}|${i.kind}|${i.title}`;

const scenarios = () => [
  ['add the same workout twice: one row, the second says "Already in your plan"', async (h) => {
    const { alice } = h;
    const list = async (from, to) => (await h.call(alice, 'GET', `${API}?from=${from}&to=${to}`)).items;
    const add = (body) => h.call(alice, 'POST', API, { today: h.today, kind: 'strength', ...body });
    const d = h.plus(10);
    const first = await add({ date: d, title: 'Upper body', minutes: 45, exercises: [{ name: 'Bench press', sets: 3, reps: 8, kg: 60 }] });
    assert.equal(first.status, 201); assert.equal(first.alreadyInPlan, false);
    const second = await add({ date: d, title: 'Upper body', minutes: 60, note: 'heavier', exercises: [{ name: 'Squat' }] });
    assert.equal(second.status, 200, 'no error');
    assert.equal(second.success, true); assert.equal(second.alreadyInPlan, true); assert.equal(second.message, 'Already in your plan');
    assert.equal(second.item._id, first.item._id, 'the one that exists is returned');
    assert.equal(second.item.minutes, 45, 'and it is returned as it is, not updated'); assert.equal(second.item.note, ''); assert.deepEqual(second.item.exercises.map((e) => e.name), ['Bench press']);
    assert.equal((await add({ date: d, title: '  Upper   body ' })).alreadyInPlan, true, 'spacing is cleaned the same way as when it was saved');
    assert.equal((await list(d, d)).length, 1);
    // anything different is a different workout
    for (const change of [{ title: 'Lower body' }, { kind: 'cardio' }, { date: h.plus(11) }]) {
      const r = await add({ date: d, title: 'Upper body', ...change });
      assert.equal(r.status, 201, JSON.stringify(change)); assert.equal(r.alreadyInPlan, false);
    }
    assert.equal((await list(d, h.plus(11))).length, 4);
    // a title is filled in from the kind, so two plain rest days on one day are the same workout
    const rest = h.plus(12);
    assert.equal((await add({ date: rest, kind: 'rest' })).status, 201);
    const again = await add({ date: rest, kind: 'rest' });
    assert.equal(again.status, 200); assert.equal(again.alreadyInPlan, true);
    assert.equal((await list(rest, rest)).length, 1);
    // what was there before still holds: no planning for days that are over, bad input is refused
    assert.equal((await add({ date: h.plus(-1), title: 'Late' })).status, 400);
    assert.equal((await add({ date: d, kind: 'yoga' })).status, 400);
    // each person has their own plan
    const bob = await h.call(h.bob, 'POST', API, { today: h.today, kind: 'strength', date: d, title: 'Upper body' });
    assert.equal(bob.status, 201); assert.equal(bob.alreadyInPlan, false);
  }],

  ['repeat the same pattern twice: the second adds nothing, even without a clientId', async (h) => {
    const { alice } = h;
    const start = P.mondayOf(h.plus(30));
    const pattern = [{ dow: 1, kind: 'strength', title: 'Push', minutes: 50 }, { dow: 3, kind: 'strength', title: 'Pull', minutes: 50 }, { dow: 5, kind: 'cardio', title: 'Run', minutes: 30 }, { dow: 7, kind: 'rest' }];
    const send = () => h.call(alice, 'POST', `${API}/repeat`, { from: start, today: h.today, weeks: 3, pattern });     // no clientId: every call is its own series
    const a = await send();
    assert.equal(a.status, 201); assert.equal(a.created, 12); assert.equal(a.alreadyThere, 0);
    const b = await send();
    assert.equal(b.status, 200, 'no error'); assert.equal(b.success, true); assert.equal(b.created, 0); assert.equal(b.alreadyThere, 12);
    assert.notEqual(a.seriesId, b.seriesId, 'two different requests, so two different series ids: this is the case that used to double');
    const items = (await h.call(alice, 'GET', `${API}?from=${start}&to=${addD(start, 20)}`)).items;
    assert.equal(items.length, 12);
    assert.ok(items.every((i) => i.seriesId === a.seriesId));
    // a single add of one of them is the same workout too
    const single = await h.call(alice, 'POST', API, { today: h.today, date: start, kind: 'strength', title: 'Push' });
    assert.equal(single.alreadyInPlan, true); assert.equal(single.item.seriesId, a.seriesId);
  }],

  ['repeat overlapping patterns: only what is new is added', async (h) => {
    const { alice } = h;
    const start = P.mondayOf(h.plus(60));
    const repeat = (pattern, weeks) => h.call(alice, 'POST', `${API}/repeat`, { from: start, today: h.today, weeks, pattern });
    const list = async () => (await h.call(alice, 'GET', `${API}?from=${start}&to=${addD(start, 20)}`)).items;
    // Friday of week 1 added by hand first
    assert.equal((await h.call(alice, 'POST', API, { today: h.today, date: addD(start, 4), kind: 'cardio', title: 'Run', minutes: 30 })).status, 201);
    const A = await repeat([{ dow: 1, kind: 'strength', title: 'Push' }, { dow: 3, kind: 'strength', title: 'Pull' }], 2);
    assert.equal(A.created, 4);
    // B = A plus a Friday run, for one week longer: 9 workouts, 5 of them already there (4 from A, 1 by hand)
    const B = await repeat([{ dow: 1, kind: 'strength', title: 'Push' }, { dow: 3, kind: 'strength', title: 'Pull' }, { dow: 5, kind: 'cardio', title: 'Run', minutes: 30 }], 3);
    assert.equal(B.status, 201); assert.equal(B.created, 4); assert.equal(B.alreadyThere, 5);
    let items = await list();
    assert.equal(items.length, 9);
    assert.equal(new Set(items.map(keyOf)).size, 9, 'no day has the same workout twice');
    // the same workout named twice in one pattern makes one; a different title on the same day is its own workout
    const C = await repeat([{ dow: 2, kind: 'conditioning', title: 'Circuit' }, { dow: 2, kind: 'conditioning', title: 'Circuit', minutes: 20 }], 1);
    assert.equal(C.created, 1); assert.equal(C.alreadyThere, 1);
    const D = await repeat([{ dow: 2, kind: 'conditioning', title: 'Circuit B' }], 1);
    assert.equal(D.created, 1); assert.equal(D.alreadyThere, 0);
    items = await list();
    assert.equal(items.length, 11); assert.equal(new Set(items.map(keyOf)).size, 11);
  }],

  ['offline replay: the same clientId still creates exactly one item', async (h) => {
    const { alice } = h;
    const list = async (from, to) => (await h.call(alice, 'GET', `${API}?from=${from}&to=${to}`)).items;
    // one workout
    const body = { today: h.today, kind: 'strength', date: h.plus(80), title: 'Legs', minutes: 50, clientId: 'dup-replay-1' };
    const a = await h.call(alice, 'POST', API, body);
    assert.equal(a.status, 201);
    const b = await h.call(alice, 'POST', API, body);
    assert.equal(b.status, 200); assert.equal(b.item._id, a.item._id); assert.equal(b.alreadyInPlan, false, 'a replay is the add the person already made, not a notice');
    // the person edited and moved it before the replay arrived: still no second one
    assert.equal((await h.call(alice, 'PATCH', `${API}/${a.item._id}`, { title: 'Legs + core', date: h.plus(81), today: h.today })).status, 200);
    const c = await h.call(alice, 'POST', API, body);
    assert.equal(c.status, 200); assert.equal(c.item._id, a.item._id);
    assert.deepEqual((await list(h.plus(80), h.plus(81))).map((i) => `${i.date} ${i.title}`), [`${h.plus(81)} Legs + core`]);
    // a different clientId for a workout that is already there (what the person has now) is "already in your plan", not a second row
    const d = await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: h.plus(81), title: 'Legs + core', clientId: 'dup-replay-2' });
    assert.equal(d.status, 200); assert.equal(d.alreadyInPlan, true); assert.equal(d.item._id, a.item._id);
    assert.equal((await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: h.plus(81), title: 'Legs + core', clientId: 'dup-replay-2' })).status, 200);
    assert.equal((await list(h.plus(80), h.plus(81))).length, 1);

    // a repeated week
    const start = P.mondayOf(h.plus(100));
    const rep = { from: start, today: h.today, weeks: 2, pattern: [{ dow: 1, kind: 'strength', title: 'A' }, { dow: 4, kind: 'cardio', title: 'B' }], clientId: 'dup-series-1' };
    const r1 = await h.call(alice, 'POST', `${API}/repeat`, rep);
    assert.equal(r1.status, 201); assert.equal(r1.created, 4); assert.equal(r1.seriesId, 'dup-series-1');
    const r2 = await h.call(alice, 'POST', `${API}/repeat`, rep);
    assert.equal(r2.status, 200); assert.equal(r2.created, 0);
    // one was renamed and one moved to another day before the replay: nothing is made again
    const items = await list(start, addD(start, 20));
    assert.equal(items.length, 4);
    assert.equal((await h.call(alice, 'PATCH', `${API}/${items[0]._id}`, { title: 'A edited' })).status, 200);
    assert.equal((await h.call(alice, 'PATCH', `${API}/${items[1]._id}`, { date: addD(items[1].date, 1), today: h.today })).status, 200);
    const r3 = await h.call(alice, 'POST', `${API}/repeat`, rep);
    assert.equal(r3.created, 0);
    assert.equal((await list(start, addD(start, 20))).length, 4);
  }],

  ['done and skipped workouts are never overwritten, by an add or by a repeat', async (h) => {
    const { alice } = h;
    const d = h.plus(120);
    const list = async () => (await h.call(alice, 'GET', `${API}?from=${d}&to=${d}`)).items;
    const done = (await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: d, title: 'Done one', minutes: 45 })).item;
    const skipped = (await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: d, title: 'Skipped one', minutes: 30 })).item;
    assert.equal((await h.call(alice, 'PATCH', `${API}/${done._id}`, { status: 'done' })).item.status, 'done');
    assert.equal((await h.call(alice, 'PATCH', `${API}/${skipped._id}`, { status: 'skipped' })).item.status, 'skipped');
    // adding them again with other details
    const d2 = await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: d, title: 'Done one', minutes: 99, note: 'new', exercises: [{ name: 'Row' }] });
    assert.equal(d2.status, 200); assert.equal(d2.alreadyInPlan, true); assert.equal(d2.item._id, done._id);
    assert.equal(d2.item.status, 'done'); assert.equal(d2.item.minutes, 45); assert.equal(d2.item.note, ''); assert.equal(d2.item.exercises.length, 0);
    const s2 = await h.call(alice, 'POST', API, { today: h.today, kind: 'strength', date: d, title: 'Skipped one', minutes: 99 });
    assert.equal(s2.alreadyInPlan, true); assert.equal(s2.item._id, skipped._id); assert.equal(s2.item.status, 'skipped'); assert.equal(s2.item.minutes, 30);
    // a repeat that covers the same days
    const rep = await h.call(alice, 'POST', `${API}/repeat`, { from: P.mondayOf(d), today: h.today, weeks: 1, pattern: [{ dow: dowOf(d), kind: 'strength', title: 'Done one', minutes: 10 }, { dow: dowOf(d), kind: 'strength', title: 'Skipped one' }] });
    assert.equal(rep.status, 200); assert.equal(rep.created, 0); assert.equal(rep.alreadyThere, 2);
    const items = await list();
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((i) => `${i.title}:${i.status}:${i.minutes}`).sort(), ['Done one:done:45', 'Skipped one:skipped:30']);
    // undo puts it back to planned, still one row
    assert.equal((await h.call(alice, 'PATCH', `${API}/${done._id}`, { status: 'planned' })).item.status, 'planned');
    assert.equal((await list()).length, 2);
  }],

  ['a full plan still answers "already in your plan" for what is already there', async (h) => {
    const { carol } = h;
    const d = h.plus(400);
    await h.fill(carol, P.MAX_ITEMS_PER_PERSON, d);                                    // 'Filler 0' … on day d, kind custom
    const there = await h.call(carol, 'POST', API, { today: h.today, kind: 'custom', date: d, title: 'Filler 0' });
    assert.equal(there.status, 200); assert.equal(there.alreadyInPlan, true);
    const fresh = await h.call(carol, 'POST', API, { today: h.today, kind: 'custom', date: d, title: 'Something new' });
    assert.equal(fresh.status, 400); assert.match(fresh.message, /plan is full/i);
    const rep = (title) => h.call(carol, 'POST', `${API}/repeat`, { from: P.mondayOf(d), today: h.today, weeks: 1, pattern: [{ dow: dowOf(d), kind: 'custom', title }] });
    const same = await rep('Filler 0');
    assert.equal(same.status, 200); assert.equal(same.created, 0); assert.equal(same.alreadyThere, 1);
    assert.equal((await rep('Something new')).status, 400);
  }],
];

module.exports = { scenarios, API };
