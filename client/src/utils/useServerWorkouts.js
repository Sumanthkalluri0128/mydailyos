// The finished workouts the SERVER has (GET /api/lifts/workouts), for History: the ones done on the phone or in another browser, and the ones a cleared
// browser forgot. Same idea as useSmartPlan: the last answer is kept in this browser (per signed-in email), so History opens at once and works with no connection.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../config/api";

const KEY = (owner) => `ff-wp-hist-v1:${owner || "guest"}`;
const readCache = (owner) => { try { const j = JSON.parse(localStorage.getItem(KEY(owner)) || "null"); return j && Array.isArray(j.list) ? j : null; } catch { return null; } };
const writeCache = (owner, data) => { try { localStorage.setItem(KEY(owner), JSON.stringify(data)); } catch { /* storage full or private mode */ } };

/** @returns { list, status: "loading" | "ready" | "cached" | "error", reload } */
export default function useServerWorkouts(owner, today) {
  const [state, setState] = useState(() => { const c = readCache(owner); return c ? { list: c.list, status: "cached" } : { list: [], status: "loading" }; });
  const alive = useRef(true);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await apiFetch(`/api/lifts/workouts?days=730&date=${today}`);
      let j = null;
      try { j = await r.json(); } catch { /* not JSON */ }
      if (!r.ok || !j || j.success === false) throw new Error(`Request failed (${r.status})`);
      if (!alive.current) return;
      const offline = r.headers.get("X-FlexFit-Offline") === "1";
      const list = Array.isArray(j.workouts) ? j.workouts : [];
      setState({ list, status: offline ? "cached" : "ready" });
      if (!offline) writeCache(owner, { list, at: Date.now() });
    } catch {
      if (alive.current) setState((s) => ({ ...s, status: s.list.length ? "cached" : "error" }));
    } finally { busy.current = false; }
  }, [owner, today]);

  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);
  // back online, the tab comes back to the front, or a workout was just saved / deleted (the page announces it with ff:refresh): take the server's newest list
  useEffect(() => {
    const again = () => { if (document.visibilityState !== "hidden") load(); };
    window.addEventListener("online", again);
    window.addEventListener("ff:refresh", again);
    document.addEventListener("visibilitychange", again);
    return () => { window.removeEventListener("online", again); window.removeEventListener("ff:refresh", again); document.removeEventListener("visibilitychange", again); };
  }, [load]);

  return { ...state, reload: load };
}
