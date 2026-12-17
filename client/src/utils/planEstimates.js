// Minutes and kcal of the Smart and Classic days, from the same shared estimator the phone uses.
import { CLASSIC_WEEK, estimateDay, smartDays } from "./activePlan.js";
import { estimateBurn, plannedDayEstimate } from "./energy.js";

const numbers = (real, kg) => {
  const e = estimateDay(real, kg, plannedDayEstimate, (min) => Math.round(estimateBurn(3.5, kg, min)));
  return { minutes: `${e.totalMin}`, kcal: e.totalKcal ?? "—" };
};
/** Day objects of the web plan with their numbers replaced. program: the Smart program, or null for Classic. */
export function withEstimates(days, program, kg) {
  const real = program ? smartDays(program) : CLASSIC_WEEK;
  return days.map((d, i) => {
    const r = real[(d.dow || i + 1) - 1];
    if (!r || d.kind === "rest") return d;
    const wayNumbers = {};
    for (const [k, items] of Object.entries(r.ways || {})) wayNumbers[k] = numbers({ kind: "strength", items }, kg);
    return { ...d, ...numbers(r, kg), wayNumbers };
  });
}
