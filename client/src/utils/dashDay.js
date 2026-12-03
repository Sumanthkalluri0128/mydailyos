// The website's start-up load: ONE request, /api/progress/day?date=...&include=profile,habits,weights,tasks,steps, instead of eight
// (food summary, activity summary, tasks, habits, habit logs, water, weights, profile). Pure (no React, no fetch of its own),
// so utils/dashDay.test.js can count the requests.
//   include=profile -> the very same profile GET /api/profile returns (server: lib/profileLoad.js)    tasks -> in GET /api/tasks order
//   include=steps   -> summary.stepsUpdatedAt                                                           weights -> up to 1500, like GET /api/weight

export const DASH_INCLUDE = "profile,habits,weights,tasks,steps";
export const dashPath = (date) => `/api/progress/day?date=${date}&include=${DASH_INCLUDE}`;

/** Splits the one answer into the pieces App keeps in state (same shapes the separate requests gave). null when the answer is not a day. */
export function dashFromDay(day) {
  if (!day || day.success === false || !day.summary) return null;
  const s = day.summary;
  const water = Number(s.waterMl) || 0;
  return {
    food: { calories: s.calories, protein: s.protein, carbohydrates: s.carbohydrates, fat: s.fat, fiber: s.fiber, sugar: s.sugar, sodium: s.sodium, meals: s.meals, eventExtra: Number(day.eventExtra) || 0 },
    activity: { caloriesBurned: s.caloriesBurned, workoutCalories: s.workoutCalories, stepCalories: s.stepCalories, stepOverlap: s.stepOverlap, overlapMinutes: s.overlapMinutes, steps: s.steps, stepsUpdatedAt: s.stepsUpdatedAt, stepDistanceKm: s.stepDistanceKm, totalMinutes: s.exerciseMinutes },
    tasks: Array.isArray(day.tasks) ? day.tasks : [],
    habits: Array.isArray(day.habitDefs) ? day.habitDefs : [],
    habitLogs: Array.isArray(day.habits) ? day.habits : [],
    water: { totalMl: water, totalLiters: water / 1000 },
    weight: Array.isArray(day.weightLogs) ? day.weightLogs : null,
    profile: day.profile && typeof day.profile === "object" ? day.profile : null,
  };
}

/**
 * Loads everything the dashboard needs. `fetchJson(path)` returns the parsed answer.
 * A server older than this site answers include=profile with the raw profile (no `targets`) or ignores include: only then the
 * two missing parts are asked the old way, so the calorie target never differs from the profile screen.
 */
export async function loadDash({ fetchJson, date }) {
  const parts = dashFromDay(await fetchJson(dashPath(date)));
  if (!parts) throw new Error("The server sent an answer the dashboard does not understand.");
  if (!parts.profile || parts.profile.targets === undefined) {
    try { const p = await fetchJson("/api/profile"); if (p && p.success && p.profile) parts.profile = p.profile; } catch { /* keep what the day answer had */ }
  }
  if (!parts.weight) {
    try { const w = await fetchJson("/api/weight"); if (w && w.success) parts.weight = w.logs || []; } catch { /* weigh-ins stay empty */ }
  }
  return parts;
}
