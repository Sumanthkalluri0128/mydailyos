import { useEffect, useState } from "react";
import { useCoachTone } from "../utils/coachTone";
import { apiFetch } from "../config/api";
import { notify } from "../utils/notify";

const MEALS = [["breakfast", "🌅 Breakfast"], ["lunch", "☀️ Lunch"], ["dinner", "🌙 Dinner"], ["snacks", "🍎 Snacks"]];

// Restaurant / party / "no idea exactly": log an estimate, optionally as a range. The midpoint counts; the range is kept in the note.
export default function EatingOut({ date, defaultMeal = "dinner", onLogged }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [meal, setMeal] = useState(defaultMeal);
  const [busy, setBusy] = useState(false);
  const [dishes, setDishes] = useState([]);
  const padPct = useCoachTone().eatingOutPadPct || 15; // raised during festival / trip mode
  const [pad, setPad] = useState(true); // restaurant food hides oil and big portions: add 15% by default

  const lo = Number(low), hi = Number(high);
  const mid = lo > 0 && hi >= lo ? Math.round((lo + hi) / 2) : lo > 0 && !hi ? lo : 0;
  const valid = name.trim() && mid > 0;

  // Typical calories for restaurant dishes you type, so you pick a size instead of guessing.
  useEffect(() => {
    const q = name.trim();
    if (q.length < 3) { setDishes([]); return undefined; }
    const t = setTimeout(() => {
      apiFetch(`/api/foods/dish-range?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((d) => setDishes(d.dishes || [])).catch(() => setDishes([]));
    }, 350);
    return () => clearTimeout(t);
  }, [name]);
  const applyRange = (v) => { setLow(String(Math.round(v * 0.9))); setHigh(String(Math.round(v * 1.1))); };

  const save = async () => {
    setBusy(true);
    try {
      const res = await apiFetch("/api/food-logs/quick", {
        method: "POST",
        body: JSON.stringify({ date, mealType: meal, name: name.trim(), calories: mid, caloriesLow: hi ? lo : 0, caloriesHigh: hi || 0, padPct: pad ? padPct : 0, clientId: `eo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Could not log that");
      notify(`Logged ~${pad ? Math.round(mid * (1 + padPct / 100)) : mid} kcal to ${meal}.`, "success");
      setName(""); setLow(""); setHigh(""); setOpen(false);
      onLogged?.();
    } catch (e) { notify(e.message, "error"); } finally { setBusy(false); }
  };

  if (!open) return <button className="secondary-button eating-out-toggle" onClick={() => setOpen(true)}>🍽️ Eating out? Log an estimate</button>;
  return (
    <div className="large-card text-logger">
      <div className="section-header"><div><h2>🍽️ Eating out</h2><p>No exact numbers? Enter a guess — or a range, and we'll log the middle.</p></div>
        <button className="link-button" onClick={() => setOpen(false)}>Close</button></div>
      <div className="text-logger-row eating-out-row">
        <input placeholder="What was it? (e.g. Biryani at Paradise)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="What did you eat" />
        <input type="number" min="0" placeholder="kcal (low)" value={low} onChange={(e) => setLow(e.target.value)} aria-label="Calories, low estimate" />
        <input type="number" min="0" placeholder="kcal (high, optional)" value={high} onChange={(e) => setHigh(e.target.value)} aria-label="Calories, high estimate" />
        <select value={meal} onChange={(e) => setMeal(e.target.value)} aria-label="Meal">{MEALS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
      </div>
      {mid > 0 && <p className="card-description">Will log about <strong>{mid} kcal</strong>{hi ? ` (range ${lo}–${hi})` : ""}. Tip: restaurant portions are usually bigger than home portions — lean toward the higher number when unsure.</p>}
      {dishes.length > 0 && !lo && (
        <div className="eo-dishes">
          <small>Typical for this dish, tap a size:</small>
          {dishes.slice(0, 3).map((d) => (
            <div key={d.name}><strong>{d.name}</strong>
              <span className="serving-chips">
                <button type="button" className="chip" onClick={() => applyRange(d.small)}>Small ~{d.small}</button>
                <button type="button" className="chip" onClick={() => applyRange(d.regular)}>Regular ~{d.regular}</button>
                <button type="button" className="chip" onClick={() => applyRange(d.large)}>Large ~{d.large}</button>
              </span>
            </div>
          ))}
        </div>
      )}
      <label className="eo-pad"><input type="checkbox" checked={pad} onChange={(e) => setPad(e.target.checked)} /> Add a {padPct}% safety buffer for hidden oil and bigger portions (recommended)</label>
      <button className="primary-button" disabled={busy || !valid} onClick={save}>Log estimate</button>
    </div>
  );
}
