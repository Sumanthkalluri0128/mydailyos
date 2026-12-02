import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { getLocalDate } from "../utils/date";
import { dayBalance, expectedEnergy, overlapMinutesOf } from "../utils/energy";
import GoalBar from "./GoalBar";

// "How much should I eat for my weight, and where am I today?" Uses the ONE shared energy model (same numbers as the
// mobile app and the server): only activity beyond what the daily target already assumes earns extra food.
// Fetches its own data; change `refreshKey` after logging food, exercise or steps to reload it.
export default function CalorieBalance({ refreshKey = 0, collapsible = false, showProgress = true, compact = false }) {
  const [state, setState] = useState({ loading: true, profile: null, eaten: 0, workout: 0, stepKcal: 0, workoutMinutes: 0, extra: 0 });
  const [pulse, setPulse] = useState(0);
  // Gym log exercises reach the server a moment after they are saved (utils/gymSyncRunner.js): reload when they do.
  useEffect(() => { const f = () => setPulse((n) => n + 1); window.addEventListener("ff:refresh", f); return () => window.removeEventListener("ff:refresh", f); }, []);

  useEffect(() => {
    let alive = true;
    const date = getLocalDate();
    (async () => {
      try {
        const get = async (path) => (await apiFetch(`${API_URL}${path}`)).json();
        const [p, f, a] = await Promise.all([
          get("/api/profile"),
          get(`/api/food-logs/summary?date=${date}`),
          get(`/api/activities/summary?date=${date}`),
        ]);
        const sm = a.summary || {};
        const stepKcal = Number(sm.stepCalories || 0);
        const workout = Number(sm.workoutCalories ?? Math.max(0, Number(sm.caloriesBurned || 0) - stepKcal));
        if (alive) setState({ loading: false, profile: p.profile || null, eaten: Number(f.summary?.calories || 0), workout, stepKcal, workoutMinutes: overlapMinutesOf(sm), extra: Number(f.summary?.eventExtra || 0) });
      } catch {
        if (alive) setState((s) => ({ ...s, loading: false }));
      }
    })();
    return () => { alive = false; };
  }, [refreshKey, pulse]);

  if (state.loading) return null;
  const e = expectedEnergy(state.profile);
  if (!e) {
    return (
      <div className="card balance-card">
        <h3>Your calorie target</h3>
        <p className="balance-sub">Add your weight, height and age in your profile to see how many calories you should eat each day.</p>
      </div>
    );
  }
  const b = dayBalance(state.profile, { eaten: state.eaten, workout: state.workout, steps: state.stepKcal, workoutMinutes: state.workoutMinutes, extra: Number(state.extra || 0) });   // festival / trip / diet-break room, same as Home
  const deficit = b.net >= 0;
  const goal = e.direction === "lose" ? "to lose weight" : e.direction === "gain" ? "to gain weight" : "to maintain weight";
  const n = (v) => Math.round(v).toLocaleString();
  const header = (
    <>
      <h3>{collapsible ? "Your calorie plan" : "Calories for your weight"}</h3>
      <p className="balance-sub">
        Based on {e.weightKg} kg · eat about <strong>{n(b.target)} kcal</strong> a day {goal}
        {e.mode === "manual" ? " (your own target)" : ""}.
      </p>
    </>
  );
  const body = (
    <>
      {showProgress && (
        <>
          <div className="balance-line"><span>Eaten today</span><strong>{n(b.eaten)} / {n(b.budget)} kcal</strong></div>
          <GoalBar value={b.eaten} target={b.budget} unit="kcal" color="#e8823a" overIsBad />
        </>
      )}
      <div className="balance-rows">
        <div><span>{e.mode === "manual" ? "Daily target (yours)" : "Daily target (what to eat)"}</span><strong>{n(b.target)} kcal</strong></div>
        <div><span>Maintenance (what you burn)</span><strong>{n(e.tdee)} kcal</strong></div>
        <div><span>Activity today (workouts {n(state.workout)} + steps {n(state.stepKcal)}{b.stepOverlap ? ` − ${n(b.stepOverlap)} already in the workout` : ""})</span><strong>{n(b.burned)} kcal</strong></div>
        <div><span>Already counted in your target</span><strong>− {n(Math.min(b.burned, e.baselineActivityKcal))} kcal</strong></div>
        <div><span>Extra food earned by activity</span><strong>+ {n(b.bonus)} kcal</strong></div>
      </div>
      <div className={`balance-result ${deficit ? "deficit" : "surplus"}`}>
        <strong>{deficit ? "Calorie deficit" : "Calorie surplus"}: {n(Math.abs(b.net))} kcal</strong>
        <span>{deficit ? "Below" : "Above"} what you burn today (maintenance + extra activity − food) ≈ {b.fatKg.toFixed(2)} kg of body {deficit ? "fat lost" : "weight gained"} if every day were like this.</span>
      </div>
    </>
  );
  if (compact) {
    const left = b.budget - b.eaten;
    return (
      <div className="card balance-card balance-compact">
        <div className="balance-line"><span>Eaten today</span><strong>{n(b.eaten)} / {n(b.budget)} kcal</strong></div>
        <GoalBar value={b.eaten} target={b.budget} unit="kcal" color="#e8823a" overIsBad />
        <p className="balance-sub balance-compact-sub">
          {left >= 0 ? `${n(left)} kcal left` : `${n(-left)} kcal over`} · eat about <strong>{n(b.target)} kcal</strong> a day {goal}
          {deficit ? ` · deficit ${n(Math.abs(b.net))} kcal so far` : ` · surplus ${n(Math.abs(b.net))} kcal so far`}
        </p>
        <details className="plan-details">
          <summary>How is this worked out? <span className="plan-chevron" aria-hidden="true">⌄</span></summary>
          <div className="balance-rows">
            <div><span>{e.mode === "manual" ? "Daily target (yours)" : "Daily target (what to eat)"}</span><strong>{n(b.target)} kcal</strong></div>
            <div><span>Maintenance (what you burn)</span><strong>{n(e.tdee)} kcal</strong></div>
            <div><span>Activity today (workouts {n(state.workout)} + steps {n(state.stepKcal)}{b.stepOverlap ? ` − ${n(b.stepOverlap)} already in the workout` : ""})</span><strong>{n(b.burned)} kcal</strong></div>
            <div><span>Already counted in your target</span><strong>− {n(Math.min(b.burned, e.baselineActivityKcal))} kcal</strong></div>
            <div><span>Extra food earned by activity</span><strong>+ {n(b.bonus)} kcal</strong></div>
          </div>
          <div className={`balance-result ${deficit ? "deficit" : "surplus"}`}>
            <strong>{deficit ? "Calorie deficit" : "Calorie surplus"}: {n(Math.abs(b.net))} kcal</strong>
            <span>{deficit ? "Below" : "Above"} what you burn today (maintenance + extra activity − food) ≈ {b.fatKg.toFixed(2)} kg of body {deficit ? "fat lost" : "weight gained"} if every day were like this.</span>
          </div>
        </details>
      </div>
    );
  }
  if (collapsible) {
    return (
      <details className="card balance-card plan-details">
        <summary>{header}<span className="plan-chevron" aria-hidden="true">⌄</span></summary>
        {body}
      </details>
    );
  }
  return (
    <div className="card balance-card">
      {header}
      {body}
    </div>
  );
}
