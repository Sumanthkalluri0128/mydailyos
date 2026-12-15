// "Fresh start" (profile > Your data): the words of the confirm dialog and what the web app does after the server has reset.
import { apiFetch } from "../config/api";
import { clearSavedReads } from "../offline/offlineApi";
import { getLocalDate } from "./date";

export { FRESH_TITLE, freshStartMessage } from "./freshStartText";

/** Sends the reset (the server refuses without confirm:true), then drops the saved copies of reads and asks every open screen to reload. Returns the server's summary. */
export async function runFreshStart(today = getLocalDate()) {
  const res = await apiFetch("/api/account/fresh-start", { method: "POST", body: JSON.stringify({ today, confirm: true }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || "Could not start fresh");
  try { localStorage.removeItem("mydailyos_dash_v1"); } catch { /* private mode */ }   // the saved dashboard copy shows the old targets
  await clearSavedReads();
  try { window.dispatchEvent(new Event("ff:refresh")); } catch { /* ignore */ }
  return data;
}
