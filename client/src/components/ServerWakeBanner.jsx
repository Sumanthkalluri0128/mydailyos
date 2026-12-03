import { useEffect, useState, useSyncExternalStore } from "react";
import { serverWake, warmUp } from "../config/api";
import { report } from "../utils/telemetryClient";
import "./offlineBanner.css";

const IDLE_MS = 10 * 60 * 1000; // free hosting sleeps after ~15 min; re-check if the tab was away this long

// Shows the state of the page's ONE health check (config/api.js serverWake; the banner pings nothing itself). Appears if the server is still waking after a
// couple of seconds, says plainly that saved data is shown meanwhile, and hides the moment the server answers anything (the check or the first real request).
export default function ServerWakeBanner() {
  const st = useSyncExternalStore(serverWake.subscribe, serverWake.getState);
  const waking = st.phase === "waking";
  const [secs, setSecs] = useState(0);

  useEffect(() => {
    if (!waking) { setSecs(0); return undefined; }
    const tick = () => setSecs(Math.round((Date.now() - st.since) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [waking, st.since]);

  useEffect(() => { if (st.phase === "up" && st.wokeAfterMs && navigator.onLine) report({ wakeMs: st.wokeAfterMs }); }, [st.phase, st.wokeAfterMs]); // a slow answer = the free server was waking up

  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > IDLE_MS) { hiddenAt = 0; warmUp(true); } // the server may have gone back to sleep
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  if (!waking) return null;
  return (
    <div className="offline-banner warn" role="status" aria-live="polite">
      <span>⏳ The server is waking up{secs > 0 ? ` (${secs}s)` : ""}. You are seeing your saved data. Anything you add is kept and syncs once it is awake (up to a minute).</span>
    </div>
  );
}
