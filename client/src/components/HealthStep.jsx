import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { useT } from "../i18n";
import { HEALTH_STEP_IDS, toggleHealthFlag } from "../utils/energy";

export async function saveHealth(flags) {
  const res = await apiFetch(`${API_URL}/api/food-prefs/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "health", value: flags.length ? flags : ["none"] }) });
  if (!res.ok) throw new Error("health");
}

export function HealthChoices({ value, onChange }) {
  const { t } = useT();
  return (
    <fieldset>
      <legend>{t("safe.health")}</legend>
      <p>{t("safe.healthHint")}</p>
      {HEALTH_STEP_IDS.map((id) => (
        <label key={id} style={{ display: "block" }}>
          <input type="checkbox" style={{ width: "auto", marginRight: 8 }} checked={value.includes(id)} onChange={() => onChange(toggleHealthFlag(value, id))} />
          {t(`safe.h.${id}`)}
        </label>
      ))}
    </fieldset>
  );
}

export function HealthCard() {
  const { t } = useT();
  const [flags, setFlags] = useState(null); // null until loaded, so saving can never wipe stored answers
  const [note, setNote] = useState("");
  useEffect(() => {
    apiFetch(`${API_URL}/api/profile`).then((r) => r.json()).then((j) => { if (j.success) setFlags(j.profile?.healthFlags || []); }).catch(() => {});
  }, []);
  const save = () => saveHealth(flags).then(() => setNote("safe.saved"), () => setNote("safe.healthError"));
  if (!flags) return null;
  return (
    <div className="card">
      <HealthChoices value={flags} onChange={(v) => { setFlags(v); setNote(""); }} />
      <button type="button" onClick={save}>{t("safe.save")}</button>
      {note && <p>{t(note)}</p>}
    </div>
  );
}
