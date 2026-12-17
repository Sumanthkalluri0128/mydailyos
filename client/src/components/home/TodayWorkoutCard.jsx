// Today's workout on Home: always from the active plan.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../config/api";
import { currentOwner } from "../../utils/cacheOwner";
import { getLocalDate } from "../../utils/date";
import useSmartPlan, { smartUsable } from "../../utils/useSmartPlan";
import { useFlag } from "../../utils/flagStore";
import { loadState } from "../../utils/workoutStore";
import { reconcile } from "../../utils/customPlanSync";
import { activePlan, estimateDay } from "../../utils/activePlan";
import { estimateBurn, plannedDayEstimate } from "../../utils/energy";
import { mainKgNow, useMainWeight } from "../../utils/mainWeight";
import { tellPlanLost } from "../../utils/planLost";

export default function TodayWorkoutCard({ onOpen }) {
  const owner = useMemo(() => currentOwner(), []);
  const today = getLocalDate();
  const smart = useSmartPlan(owner, today);
  const smartFlag = useFlag("smart-program", true);
  const kg = mainKgNow(useMainWeight());
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      const local = loadState(owner);
      let remote = null;
      try { const res = await apiFetch("/api/custom-plans"); if (res.ok) remote = await res.json(); } catch { /* offline: what this browser holds */ }
      const r = reconcile({ plans: local.plans || [], source: local.source || "auto", sync: local.planSync }, remote);
      if (r.lost) {
        tellPlanLost(r.lost.id, r.lost.name);
        if (r.pushSource) apiFetch("/api/custom-plans", { method: "PUT", body: JSON.stringify({ source: r.source, today }) }).catch(() => {});
      }
      if (live) setPicked(r);
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => { live = false; document.removeEventListener("visibilitychange", load); };
  }, [owner, today]);
  if (!picked) return null;
  const data = smart.data;
  const program = smartFlag && smartUsable(data, today) ? data.plan.training.program : null;
  const plan = activePlan({ source: picked.source, plans: picked.plans, program });
  const day = plan.days[(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];
  const e = estimateDay(day, kg, plannedDayEstimate, (min) => Math.round(estimateBurn(3.5, kg, min)));
  const rest = day.kind === "rest";
  return (
    <div className="pn">
      <header>
        <span className="pn-ic v">🏋️</span>
        <div>
          <h2>Today&apos;s workout</h2>
          <p>{rest ? day.title : `${day.title} · about ${e.totalMin} min${e.totalKcal ? ` · ${e.totalKcal} kcal (estimated)` : ""}`} · {plan.name}</p>
        </div>
        <button type="button" className="pn-btn" onClick={onOpen}>Open</button>
      </header>
    </div>
  );
}
