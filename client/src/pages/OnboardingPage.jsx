import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { postWeighIn } from "../utils/weighIn";
import { saveWithWeighIn } from "../utils/profileSave";
import { WEIGHT_MIN_KG, WEIGHT_MAX_KG } from "../utils/weightRange";

import { HealthChoices, saveHealth } from "../components/HealthStep";
import { useT } from "../i18n";
import { missingPlanChoices, ageFromDob } from "../utils/energy";
import { saveTapeValues } from "../utils/tapeEntry";
import { getLocalDate } from "../utils/date";

const BODY_PLANS = [["lean", "Lean & toned"], ["athletic", "Athletic"], ["muscular", "Strong & muscular"], ["balanced", "Healthy & balanced"]];
const SITES = [["waist", "Waist"], ["chest", "Chest"], ["arm", "Upper arm"], ["thigh", "Thigh"], ["hips", "Hips"], ["neck", "Neck"]];
const json = async (path, method, body) => {
  const res = await apiFetch(`${API_URL}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok || !data.success) throw new Error(data.message || data.error || "Could not save");
  return data;
};

// First-run screen: shows the details we already have (the name comes from the Google/Gmail account or sign-up)
// as EDITABLE fields, so people confirm or change them instead of the app silently keeping them.
export default function OnboardingPage({ profile, onDone }) {
  const [form, setForm] = useState({
    name: profile?.name || "",
    dateOfBirth: profile?.dateOfBirth || "",
    phase: "",
    bodyType: "",
    targetWeightKg: "",
    sex: "",
    activityLevel: "",
    heightCm: profile?.heightCm ?? "",
    currentWeightKg: profile?.currentWeightKg ?? "",
  });
  const [health, setHealth] = useState([]);
  const { t } = useT();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const num = (x) => (x === "" || x === null ? null : Number(x));
  const [measures, setMeasures] = useState({});
  const [plan, setPlan] = useState(null);
  const age = ageFromDob(form.dateOfBirth);
  const filled = Object.fromEntries(Object.entries(measures).filter(([, v]) => String(v).trim() !== ""));
  const previewBody = age !== null && form.sex && Number(form.heightCm) && Number(form.currentWeightKg) && form.activityLevel && form.phase && form.bodyType
    ? JSON.stringify({ dateOfBirth: form.dateOfBirth, sex: form.sex, heightCm: num(form.heightCm), weightKg: num(form.currentWeightKg), activityLevel: form.activityLevel,
      phase: form.phase, type: form.bodyType, targetWeightKg: num(form.targetWeightKg), measures: filled, healthFlags: health }) : "";
  // The predicted target weight and measurements follow what is typed (a short pause, so typing does not send a request per key).
  useEffect(() => {
    setPlan(null);
    if (!previewBody) return undefined;
    let live = true;
    const timer = setTimeout(() => { json("/api/body-plan/preview", "POST", JSON.parse(previewBody)).then((d) => { if (live) setPlan(d.plan); }).catch(() => {}); }, 500);
    return () => { live = false; clearTimeout(timer); };
  }, [previewBody]);

  async function save(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError("Please enter your name."); return; }
    if (age === null || age < 1 || age > 120) { setError("Please enter your date of birth."); return; }
    if (missingPlanChoices(form).length) { setError(t("safe.choose")); return; }
    if (!Number(form.heightCm) || !Number(form.currentWeightKg)) { setError("Please enter your height and weight."); return; }
    if (!form.phase) { setError("Choose lean or bulk."); return; }
    if (!form.bodyType) { setError("Choose a body plan."); return; }
    const own = num(form.targetWeightKg);
    if (own && form.phase === "lean" && own > Number(form.currentWeightKg)) { setError("Your target is above your weight now. Choose bulk, or a lower target."); return; }
    if (own && form.phase === "bulk" && own < Number(form.currentWeightKg)) { setError("Your target is below your weight now. Choose lean, or a higher target."); return; }
    setSaving(true);
    setError("");
    try {
      if (health.length) await saveHealth(health).catch(() => { throw new Error(t("safe.healthError")); });
      const typed = String(form.currentWeightKg);
      await saveWithWeighIn({
        weightKg: typed !== "" && typed !== String(profile?.currentWeightKg ?? "") ? Number(typed) : null,
        postWeight: postWeighIn,
        patch: { name: form.name.trim(), dateOfBirth: form.dateOfBirth, sex: form.sex, activityLevel: form.activityLevel, heightCm: num(form.heightCm),
          goals: { phase: form.phase, bodyType: form.bodyType, ...(own ? { targetWeightKg: own } : {}) } },
        patchProfile: (body) => json("/api/profile", "PATCH", body),
      });
      if (Object.keys(filled).length) {
        const saved = await saveTapeValues(filled, getLocalDate());
        if (!saved.ok) throw new Error(saved.message);
      }
      // Calories, steps and training follow the body plan. Under 18 there is no calorie plan.
      if (age >= 18) await json("/api/body-plan/apply", "POST", { type: form.bodyType, date: getLocalDate(), recalc: true });
      const done = await json("/api/profile", "PATCH", { onboarded: true });
      onDone(done.profile);
    } catch (err) {
      setError(err.message || "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="onboarding">
      <form className="onboarding-card" onSubmit={save}>
        <h2>Welcome to FlexFit 👋</h2>
        <p className="onboarding-sub">Confirm your details. You can change any of them later in Profile.</p>

        <label>Name
          <input value={form.name} onChange={set("name")} maxLength={100} autoFocus />
        </label>
        <div className="onboarding-row">
          <label>Date of birth
            <input type="date" max={getLocalDate()} value={form.dateOfBirth} onChange={set("dateOfBirth")} />
            {age !== null && <small>Age {age}</small>}
          </label>
          <label>{t("safe.sex")}
            <select value={form.sex} onChange={set("sex")}>
              <option value="" disabled>—</option>
              {["male", "female", "other"].map((x) => <option key={x} value={x}>{t(`safe.${x}`)}</option>)}
            </select>
          </label>
        </div>
        <div className="onboarding-row">
          <label>Height (cm)
            <input type="number" min="50" max="250" value={form.heightCm} onChange={set("heightCm")} />
          </label>
          <label>Weight (kg)
            <input type="number" min={WEIGHT_MIN_KG} max={WEIGHT_MAX_KG} step="0.1" value={form.currentWeightKg} onChange={set("currentWeightKg")} />
          </label>
        </div>

        <label>{t("safe.activity")}
          <select value={form.activityLevel} onChange={set("activityLevel")}>
            <option value="" disabled>—</option>
            {["sedentary", "light", "moderate", "very_active"].map((x) => <option key={x} value={x}>{t(`safe.act.${x}`)}</option>)}
          </select>
        </label>
        <HealthChoices value={health} onChange={setHealth} />

        <label>Your goal
          <select value={form.phase} onChange={set("phase")}>
            <option value="" disabled>—</option>
            <option value="lean">Lean (lose fat)</option>
            <option value="bulk">Bulk (build muscle)</option>
          </select>
        </label>
        <label>Body plan
          <select value={form.bodyType} onChange={set("bodyType")}>
            <option value="" disabled>—</option>
            {BODY_PLANS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>Target weight (kg, optional)
          <input type="number" min={WEIGHT_MIN_KG} max={WEIGHT_MAX_KG} step="0.1" value={form.targetWeightKg} onChange={set("targetWeightKg")}
            placeholder={plan?.ready ? `Suggested: ${plan.goal.targetWeightKg}` : ""} />
        </label>

        <details className="onboarding-more">
          <summary>Body measurements in cm (optional)</summary>
          <div className="onboarding-grid">
            {SITES.map(([id, label]) => (
              <label key={id}>{label}
                <input type="number" step="0.1" value={measures[id] || ""} onChange={(e) => setMeasures((m) => ({ ...m, [id]: e.target.value }))} />
              </label>
            ))}
          </div>
        </details>

        {plan && !plan.ready && <p className="onboarding-note">{plan.message}</p>}
        {plan?.ready && (
          <div className="onboarding-plan" aria-live="polite">
            <b>{plan.calories?.toLocaleString()} kcal a day · target {plan.goal.targetWeightKg} kg{plan.goal.weeks ? ` in about ${plan.goal.weeks} weeks` : ""}</b>
            <span>Estimated target measurements: {plan.targets.map((x) => `${x.label} ${x.target} cm`).join(", ")}</span>
            {plan.safety.filter((x) => x.level !== "info").map((x) => <span key={x.id}>{x.title}. {x.detail}</span>)}
          </div>
        )}

        {error && <div className="onboarding-error">{error}</div>}
        <button className="onboarding-btn" disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
      </form>
    </div>
  );
}
