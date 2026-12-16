// What the planner adds to its message after Healthy day left some meals alone (eaten or locked meals keep their slot).
// Same wording and same test as the phone (flexfit-mobile/src/utils/plannedDay.ts).
const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const clean = (list) => MEALS.filter((m) => (Array.isArray(list) ? list : []).includes(m));

/** 'Kept your lunch and dinner as it is' (empty text when nothing was kept). */
export function keptMealsNote(meals) {
  const m = clean(meals);
  return m.length ? `Kept your ${m.join(' and ')} as it is` : '';
}
