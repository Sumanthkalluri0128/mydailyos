// Small pure helpers for the "Food tools" page and the exercise records card, kept apart from React so they can be tested.

/** Barcodes are 6-14 digits (the server checks the same). Spaces and dashes pasted in are ignored. */
export function cleanBarcode(raw) {
  const code = String(raw || "").replace(/[\s-]/g, "");
  return /^\d{6,14}$/.test(code) ? code : "";
}

/** How far along a fast is. `fast` = { startedAt, targetHours }; returns hours done, percent (0-100), and whether the goal is reached. */
export function fastProgress(fast, now = Date.now()) {
  if (!fast || !fast.startedAt) return null;
  const target = Number(fast.targetHours) || 16;
  const hours = Math.max(0, (now - new Date(fast.startedAt).getTime()) / 3600000);
  return { hours: Math.round(hours * 10) / 10, target, pct: Math.min(100, Math.round((hours / target) * 100)), reached: hours >= target, left: Math.max(0, Math.round((target - hours) * 10) / 10) };
}

/** Upcoming tasks (already sorted by the server) grouped by day, in order. */
export function groupUpcoming(tasks) {
  const out = [];
  for (const t of tasks || []) {
    let g = out[out.length - 1];
    if (!g || g.date !== t.date) { g = { date: t.date, tasks: [] }; out.push(g); }
    g.tasks.push(t);
  }
  return out;
}

/** A saved meal's total calories (the server stored each item's kcal when the meal was saved). */
export const mealKcal = (meal) => Math.round((meal?.items || []).reduce((s, i) => s + (Number(i.calories) || 0), 0));

/** One line for a record, e.g. "100 kg × 5 · est. 1RM 116.7 kg". */
export function recordLine(r) {
  if (!r) return "";
  return `${r.bestWeightKg} kg × ${r.bestWeightReps} · est. 1RM ${r.best1RM} kg`;
}
