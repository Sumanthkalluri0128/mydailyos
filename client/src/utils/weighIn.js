// A weight typed in Onboarding or Profile is a weigh-in, saved exactly like the Weight page saves one: today, on the scale used last
// (the server falls back to the main scale), one entry per day per scale.
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { getLocalDate } from "./date";

export async function postWeighIn(weightKg) {
  let scaleId = "";
  try { scaleId = localStorage.getItem("ff:lastWeightScale") || ""; } catch { /* private mode */ }
  const res = await apiFetch(`${API_URL}/api/weight`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date: getLocalDate(), weightKg, ...(scaleId ? { scaleId } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || data.error || "Could not save your weight.");
  window.dispatchEvent(new Event("ff:refresh"));
  return data;
}
