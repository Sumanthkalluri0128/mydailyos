// Saving body readings (tape measurements and body fat) from ANY screen: Health, Body plan, Gym log. One helper, one place the rules live
// (shared ranges and payloads in utils/bodyTape.js; the server keeps one reading per type per day and updates it in place).
import { apiFetch } from "../config/api";
import { buildTapeWrites } from "./bodyTape.js";
import { addPendingTape } from "./mainTape";
import { refreshMainTape } from "./tapeLoader";

/** values: { type: "typed text" }. Returns { ok: true, queued } or { ok: false, message }. Nothing is sent when a field is invalid. */
export async function saveTapeValues(values, date) {
  const built = buildTapeWrites(values, { date });
  if (!built.ok) return built;
  let queued = false;
  const sent = [];
  for (const w of built.writes) {
    let r;
    try { r = await apiFetch("/api/health-logs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w) }); }
    catch (e) { if (sent.length) addPendingTape(sent); return { ok: false, message: e && e.message ? e.message : "Could not save. Check your connection." }; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { if (sent.length) addPendingTape(sent); return { ok: false, message: d.message || `Could not save (${r.status})` }; }
    if (d.queued) queued = true;
    sent.push(w);
  }
  addPendingTape(sent);          // shown at once; dropped when the server's copy catches up
  refreshMainTape(true);
  return { ok: true, queued, count: sent.length };
}
