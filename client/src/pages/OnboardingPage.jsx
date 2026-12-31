import { useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { postWeighIn } from "../utils/weighIn";
import { saveWithWeighIn } from "../utils/profileSave";
import { WEIGHT_MIN_KG, WEIGHT_MAX_KG } from "../utils/weightRange";

import { HealthChoices, saveHealth } from "../components/HealthStep";
import { useT } from "../i18n";
import { missingPlanChoices } from "../utils/energy";

// First-run screen: shows the details we already have (the name comes from the Google/Gmail account or sign-up)
// as EDITABLE fields, so people confirm or change them instead of the app silently keeping them.
export default function OnboardingPage({ profile, onDone }) {
  const [form, setForm] = useState({
    name: profile?.name || "",
    age: profile?.age ?? "",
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

  async function save(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError("Please enter your name."); return; }
    if (missingPlanChoices(form).length) { setError(t("safe.choose")); return; }
    setSaving(true);
    setError("");
    try {
      if (health.length) await saveHealth(health).catch(() => { throw new Error(t("safe.healthError")); });
      const typed = String(form.currentWeightKg);
      const data = await saveWithWeighIn({
        weightKg: typed !== "" && typed !== String(profile?.currentWeightKg ?? "") ? Number(typed) : null,
        postWeight: postWeighIn,
        patch: { name: form.name.trim(), age: num(form.age), sex: form.sex, activityLevel: form.activityLevel, heightCm: num(form.heightCm), onboarded: true },
        patchProfile: async (body) => {
          const res = await apiFetch(`${API_URL}/api/profile`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.message || json.error || "Could not save");
          return json;
        },
      });
      onDone(data.profile);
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
          <label>Age
            <input type="number" min="1" max="120" value={form.age} onChange={set("age")} />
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

        {error && <div className="onboarding-error">{error}</div>}
        <button className="onboarding-btn" disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
      </form>
    </div>
  );
}
