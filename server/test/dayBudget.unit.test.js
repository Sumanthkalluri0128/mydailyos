// ONE day budget: Home (web + phone), the coach, the food routes, the assistant, the meal planner and the weight estimate must agree for the same day.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../lib/energy');
const DB = require('../lib/dayBudget');
const { budgetOf, entryCheck } = require('../lib/dailyCoach');

const profile = { sex: 'male', age: 32, heightCm: 178, currentWeightKg: 78.7, activityLevel: 'light', goals: { weeklyPaceKg: 0.5, targetWeightKg: 72, calorieTarget: 0 } };
const e = E.expectedEnergy(profile);

// One day, as the server's history row, with a festival window (+450), a 76 min workout and 9,000 steps.
const row = { date: '2026-12-01', calories: 2600, exerciseMinutes: 76, stepCalories: 360, caloriesBurned: 227 + 360, eventExtra: 450 };
// The same day as Home builds it: summary.eventExtra + activity.{workoutCalories, stepCalories, totalMinutes}.
const home = E.dayBalance(profile, { eaten: 2600, workout: 227, steps: 360, workoutMinutes: 76, extra: 450 });

test('the shared helper builds exactly Home\'s budget from a history row, a day summary and an activity summary', () => {
  assert.ok(e, 'profile has a plan');
  assert.equal(DB.budgetForDay(profile, row).budget, home.budget);
  assert.equal(DB.budgetForDay(profile, { calories: 2600, workoutCalories: 227, stepCalories: 360, exerciseMinutes: 76, eventExtra: 450 }).budget, home.budget);
  assert.equal(DB.budgetForDay(profile, { calories: 2600, workoutCalories: 227, stepCalories: 360, totalMinutes: 76 }, 450).budget, home.budget);
  assert.ok(home.budget >= home.target + 450, 'the event room is in the budget');
});

test('the coach (budgetOf, entryCheck) gives the same budget as Home on a festival day', () => {
  assert.equal(budgetOf(profile, row), home.budget);
  const chk = entryCheck({ profile, today: row.date, row, target: e.calorieTarget, floor: 1400, complete: true });
  assert.equal(chk.budget, Math.round(home.budget));
  assert.equal(chk.remaining, Math.round(home.budget - 2600));
});

test('a festival day is not called a heavy / cheat day by the coach when Home says it is within budget', () => {
  const festival = { ...row, calories: Math.round(home.budget) + 20, eventExtra: 450 };
  const withoutRoom = { ...festival, eventExtra: 0 };
  const a = entryCheck({ profile, today: row.date, row: festival, target: e.calorieTarget, floor: 1400, complete: true });
  const b = entryCheck({ profile, today: row.date, row: withoutRoom, target: e.calorieTarget, floor: 1400, complete: true });
  assert.ok(!['CHEAT_DAY', 'HEAVY'].includes(a.status), `with the room it is ${a.status}`);
  assert.ok(['CHEAT_DAY', 'HEAVY', 'OVER'].includes(b.status), `without the room the same food would be ${b.status}: the bug this guards`);
});

test('steps are counted once and the workout overlap is taken off, like Home', () => {
  const caloriesBurnedOnly = { calories: 2000, caloriesBurned: 587, stepCalories: 360, exerciseMinutes: 76 };
  const withNoSplit = E.dayBalance(profile, { eaten: 2000, workout: 587 });                 // what the old callers did: steps inside "workout", no overlap taken off
  const shared = DB.budgetForDay(profile, caloriesBurnedOnly);
  assert.equal(shared.budget, E.dayBalance(profile, { eaten: 2000, workout: 227, steps: 360, workoutMinutes: 76 }).budget);
  assert.ok(shared.stepOverlap >= 0);
  assert.ok(withNoSplit.budget >= shared.budget, 'the old way could only over-credit');
});

test('weight estimate and over-engine use the same budget helper (source guard)', () => {
  const root = path.join(__dirname, '..');
  const mustUse = ['lib/dailyCoach.js', 'lib/weightEstimate.js', 'lib/overEngine.js', 'lib/journeyData.js', 'routes/foodRoutes.js', 'routes/assistantRoutes.js', 'routes/mealPlanRoutes.js'];
  for (const f of mustUse) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /dayBudget/, `${f} uses lib/dayBudget.js`);
  // nobody else builds a budget by hand: a dayBalance() call that passes `workout` + `caloriesBurned` without the helper is the old bug
  const bad = [];
  for (const dir of ['lib', 'routes']) for (const f of fs.readdirSync(path.join(root, dir))) {
    if (!f.endsWith('.js') || f === 'energy.js' || f === 'dayBudget.js') continue;
    const t = fs.readFileSync(path.join(root, dir, f), 'utf8');
    if (/dayBalance\([^)]*caloriesBurned/.test(t)) bad.push(`${dir}/${f}`);
  }
  assert.deepEqual(bad, []);
});

test('the website\'s calorie card passes the day\'s event room (source guard)', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'components', 'CalorieBalance.jsx'), 'utf8');
  assert.match(t, /eventExtra/);
  assert.match(t, /extra:\s*Number\(state\.extra/);
});
