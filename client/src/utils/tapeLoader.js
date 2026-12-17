// Fills the shared tape store (utils/mainTape.js) from the server, or from the saved offline copy when there is no connection.
import { apiFetch } from "../config/api";
import { currentOwner } from "./cacheOwner";
import { getMainTape, resetMainTape, setMainTapeRows } from "./mainTape";

let storeOwner = null, last = 0, busy = null;
/** The store holds one account's readings: when a different person signs in, forget the previous one's first. */
export function bindTapeOwner() {
  const o = currentOwner() || "";
  if (storeOwner !== null && storeOwner !== o) resetMainTape();
  storeOwner = o;
  return o;
}
/** Loads every tape measurement and body fat. Calls close together share one request (force = right after a save). */
export function refreshMainTape(force = false) {
  bindTapeOwner();
  if (busy) return busy;
  if (!force && Date.now() - last < 5000 && getMainTape().loaded) return Promise.resolve();
  last = Date.now();
  busy = (async () => {
    try {
      const r = await apiFetch("/api/health-logs/body");
      if (!r.ok) return;
      const d = await r.json().catch(() => null);
      if (d && Array.isArray(d.logs)) setMainTapeRows(d.logs);
    } catch { /* offline with nothing saved: keep what we have */ } finally { busy = null; }
  })();
  return busy;
}
