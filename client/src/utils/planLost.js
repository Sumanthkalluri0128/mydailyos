import { notify } from "./notify";

/** Say once that the plan in use was deleted and the automatic one took over. */
export function tellPlanLost(id, name) {
  const key = `mydailyos.planLost.${id}`;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { /* private mode: it may be said twice */ }
  notify(`${name ? `“${name}”` : "Your own plan"} was deleted, so the automatic plan is used now.`, "info", 8000);
}
