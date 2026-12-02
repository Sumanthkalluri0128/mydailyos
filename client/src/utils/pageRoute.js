// Keeps "which page am I on" in the address bar (#/food, #/weight ...) so a reload, a stale-code refresh or a copied link
// opens the same page instead of Home. Plain functions, so they are tested without a browser.

/** Every page App.jsx can show. "dashboard" is Home (no hash). */
export const PAGES = [
  "dashboard", "foodLogger", "food", "health", "tools", "exercise", "task", "habit", "water", "weight", "profile",
  "admin", "workouts", "bodyPlan", "wplanner", "gymlog", "coach", "goals", "progress", "planner", "recipes",
];

/** "#/weight" -> "weight". "#admin" (the old admin link) -> "admin". Anything else (Google sign-in hash, nothing, junk) -> "dashboard". */
export function pageFromHash(hash) {
  const h = String(hash || "");
  if (h === "#admin") return "admin";
  const m = /^#\/([A-Za-z]+)\/?$/.exec(h);
  return m && PAGES.includes(m[1]) ? m[1] : "dashboard";
}

/** The address (path + query + hash) for a page; Home has no hash. */
export function urlForPage(page, loc) {
  const base = (loc?.pathname || "/") + (loc?.search || "");
  return !page || page === "dashboard" ? base : `${base}#/${page}`;
}
