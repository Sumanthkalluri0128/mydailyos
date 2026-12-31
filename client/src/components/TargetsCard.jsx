// Your targets: lean or bulk, goal weight and tape targets. Each box shows the plan's estimate until you type your own number.
import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { getLocalDate } from "../utils/date";
import { notify } from "../utils/notify";

const textOf = (x) => (x === null || x === undefined ? "" : String(x));
const num = (x) => (String(x).trim() === "" ? null : Number(String(x).trim().replace(",", ".")));

export default function TargetsCard({ plan, onSaved }) {
  const loadedWeight = plan.goal.custom ? textOf(plan.goal.targetWeightKg) : "";
  const loadedMeasures = Object.fromEntries(plan.targets.map((t) => [t.type, t.custom ? textOf(t.target) : ""]));
  const key = JSON.stringify([loadedWeight, loadedMeasures, plan.goal.phase]);
  const [weight, setWeight] = useState(loadedWeight);
  const [measures, setMeasures] = useState(loadedMeasures);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWeight(loadedWeight); setMeasures(loadedMeasures); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (body) => {
    setBusy(true);
    try {
      const r = await apiFetch("/api/body-plan/targets", { method: "POST", body: JSON.stringify({ ...body, date: getLocalDate() }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || j.success === false) throw new Error((j && j.message) || "Could not save your targets.");
      notify("Targets saved. Your plan is updated.", "success");
      await onSaved();
    } catch (e) { notify(e.message, "error"); } finally { setBusy(false); }
  };

  const save = () => {
    const body = {};
    if (weight !== loadedWeight) body.targetWeightKg = num(weight);
    const changed = plan.targets.filter((t) => measures[t.type] !== loadedMeasures[t.type]);
    if (changed.length) body.measures = Object.fromEntries(changed.map((t) => [t.type, num(measures[t.type])]));
    if (Object.keys(body).length) send(body);
  };
  const dirty = weight !== loadedWeight || plan.targets.some((t) => measures[t.type] !== loadedMeasures[t.type]);
  const custom = plan.goal.custom || plan.targets.some((t) => t.custom);

  return (
    <div className="bp-card">
      <h3 className="bp-h0">Your targets</h3>
      <div className="bp-chips" role="radiogroup" aria-label="Lean or bulk">
        {[["lean", "Lean (lose fat)"], ["bulk", "Bulk (build muscle)"]].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={plan.goal.phase === id} className={`bp-chip${plan.goal.phase === id ? " on" : ""}`} disabled={busy}
            onClick={() => send({ phase: id, targetWeightKg: null })}>{label}</button>
        ))}
      </div>
      <p className="bp-muted">Leave a box empty to use the estimate shown in it.</p>
      <div className="bp-targets">
        <label>Target weight (kg)
          <input inputMode="decimal" value={weight} placeholder={textOf(plan.goal.targetWeightKg)} onChange={(e) => setWeight(e.target.value)} />
        </label>
        {plan.targets.map((t) => (
          <label key={t.type}>{t.label} (cm){t.current ? <small> now {t.current}</small> : null}
            <input inputMode="decimal" value={measures[t.type] ?? ""} placeholder={textOf(t.predicted)} onChange={(e) => setMeasures((m) => ({ ...m, [t.type]: e.target.value }))} />
          </label>
        ))}
      </div>
      <p className="bp-muted">Tape targets are rough estimates from your height, body plan and target weight.</p>
      <button type="button" className="bp-btn" onClick={save} disabled={busy || !dirty}>{busy ? "Saving…" : "Save targets"}</button>
      {custom && <button type="button" className="bp-link" disabled={busy} onClick={() => send({ targetWeightKg: null, measures: Object.fromEntries(plan.targets.map((t) => [t.type, null])) })}>Reset to estimates</button>}
    </div>
  );
}
