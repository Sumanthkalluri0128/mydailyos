// The website's start-up load: ONE /api/progress/day request replaces the eight the dashboard used to send.
// The fake network below counts requests; the "old" answers are what the eight separate routes return for the same day.
import test from "node:test";
import assert from "node:assert/strict";
import { dashPath, dashFromDay, loadDash, DASH_INCLUDE } from "./dashDay.js";

const DATE = "2026-12-02";
const profile = { name: "A", onboarded: true, currentWeightKg: 77.3, units: { weight: "kg" }, goals: {}, targets: { calories: 2000 }, progress: {} };
const summary = {
  calories: 1770, protein: 146, carbohydrates: 202, fat: 41, fiber: 34, sugar: 38, sodium: 358, meals: { breakfast: 400, lunch: 700, dinner: 600, snacks: 70 },
  waterMl: 2250, exerciseMinutes: 68, workoutCalories: 500, stepCalories: 255, caloriesBurned: 755, steps: 5875, stepDistanceKm: 4.48, stepOverlap: 0, overlapMinutes: 40, stepsUpdatedAt: "2026-12-02T10:00:00.000Z",
};
const day = {
  success: true, date: DATE, summary, eventExtra: 120, tasks: [{ _id: "t1", title: "Run" }], habits: [{ habitId: "h1", completed: true }],
  profile, habitDefs: [{ _id: "h1", name: "Read" }], weightLogs: [{ date: DATE, weightKg: 77.3 }, { date: "2026-12-01", weightKg: 77.6 }],
};

// what the eight separate requests answered for that same day
const old = {
  food: { calories: 1770, protein: 146, carbohydrates: 202, fat: 41, fiber: 34, sugar: 38, sodium: 358, meals: summary.meals, eventExtra: 120 },
  activity: { caloriesBurned: 755, workoutCalories: 500, stepCalories: 255, stepOverlap: 0, overlapMinutes: 40, steps: 5875, stepsUpdatedAt: "2026-12-02T10:00:00.000Z", stepDistanceKm: 4.48, totalMinutes: 68 },
  water: { totalMl: 2250, totalLiters: 2.25 },
};

function network(answers) {
  const log = [];
  return { log, fetchJson: async (path) => { log.push(path); const k = Object.keys(answers).find((x) => path.startsWith(x)); if (!k) throw new Error("no answer for " + path); return answers[k]; } };
}

test("the dashboard asks for everything in one path", () => {
  assert.equal(dashPath(DATE), `/api/progress/day?date=${DATE}&include=${DASH_INCLUDE}`);
  assert.equal(DASH_INCLUDE, "profile,habits,weights,tasks,steps");
});

test("one answer gives every piece, in the same shape the eight requests gave", () => {
  const p = dashFromDay(day);
  assert.deepEqual(p.food, old.food, "food summary incl. sodium and eventExtra");
  assert.deepEqual(p.activity, old.activity, "activity summary incl. stepsUpdatedAt, stepDistanceKm, totalMinutes");
  assert.deepEqual(p.water, old.water);
  assert.deepEqual(p.tasks, day.tasks);
  assert.deepEqual(p.habits, day.habitDefs);
  assert.deepEqual(p.habitLogs, day.habits);
  assert.deepEqual(p.weight, day.weightLogs);
  assert.equal(p.profile.targets.calories, 2000);
  assert.equal(dashFromDay({ success: false }), null);
  assert.equal(dashFromDay(null), null);
});

test("start-up: 1 request (was 8), none of the old routes", async () => {
  const net = network({ "/api/progress/day": day });
  const parts = await loadDash({ fetchJson: net.fetchJson, date: DATE });
  assert.equal(net.log.length, 1);
  assert.equal(net.log[0], dashPath(DATE));
  for (const gone of ["/api/food-logs/summary", "/api/activities/summary", "/api/tasks", "/api/habits", "/api/water", "/api/weight", "/api/profile"]) assert.ok(!net.log.some((p) => p.startsWith(gone)), gone);
  assert.equal(parts.profile.currentWeightKg, 77.3);
  console.log(`[web] dashboard start-up: ${net.log.length} request (was 8)`);
});

test("a server older than this site (raw profile, no weigh-ins) is topped up with the two old requests so targets never differ", async () => {
  const net = network({
    "/api/progress/day": { ...day, profile: { name: "raw", onboarded: true }, weightLogs: undefined },
    "/api/profile": { success: true, profile }, "/api/weight": { success: true, logs: [{ date: DATE, weightKg: 77 }] },
  });
  const parts = await loadDash({ fetchJson: net.fetchJson, date: DATE });
  assert.equal(net.log.length, 3);
  assert.equal(parts.profile.targets.calories, 2000);
  assert.equal(parts.weight.length, 1);
});

test("an answer that is not a day (sign-in expired, server error) is an error, so the saved copy on screen stays", async () => {
  const net = network({ "/api/progress/day": { success: false, message: "Unauthorized" } });
  await assert.rejects(() => loadDash({ fetchJson: net.fetchJson, date: DATE }));
});
