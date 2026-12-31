// The "Day complete" tick under the day's food. Maintenance is learned from complete days only (utils/completeDay.js).
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../config/api";
import { API_URL } from "../../config";
import { pendingOps } from "../../offline/offlineApi";
import { getLocalDate } from "../../utils/date";
import { notify } from "../../utils/notify";
import { DAY_PATH, dayCompleteHint, dayCompleteOverlay } from "../../utils/completeDay.js";

export function DayComplete({ date, refreshKey }) {
  const [status, setStatus] = useState(null);
  const seq = useRef(0);   // an older answer never overwrites a newer one (or a newer tap)

  const load = useCallback(async () => {
    const id = ++seq.current;
    let next = null;
    try {
      const r = await apiFetch(`${API_URL}${DAY_PATH}?date=${date}&today=${getLocalDate()}`);
      const d = await r.json();
      if (r.ok && d.success) next = d;
    } catch { /* offline: only the waiting tick is known */ }
    try { next = dayCompleteOverlay(next, await pendingOps(), date); } catch { /* no queue */ }
    if (id === seq.current) setStatus(next && { ...next, date });
  }, [date]);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => {
    window.addEventListener("flexfit:synced", load);
    return () => window.removeEventListener("flexfit:synced", load);
  }, [load]);

  const shown = status && status.date === date ? status : null;
  const toggle = async (complete) => {
    const before = shown;
    seq.current += 1;
    setStatus({ ...(before || {}), date, complete });
    try {
      const r = await apiFetch(`${API_URL}${DAY_PATH}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, complete }), meta: { label: `Day complete ${date}` } });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.message || "Could not save the tick."); }
      await load();
    } catch (e) { setStatus(before); notify(e.message || "Could not save the tick.", "error"); }
  };

  const hint = dayCompleteHint(shown, date, getLocalDate());
  return (
    <div className="day-complete">
      <label>
        <input type="checkbox" checked={shown?.complete === true} onChange={(e) => toggle(e.target.checked)} />
        <span>Day complete</span>
      </label>
      <p>Tick this once everything you ate and drank is logged.{hint ? ` ${hint}` : ""}</p>
    </div>
  );
}
