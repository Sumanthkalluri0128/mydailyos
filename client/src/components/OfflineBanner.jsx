import { useEffect, useState, useSyncExternalStore } from "react";
import { getOfflineState, subscribeOffline, getDropped, clearDropped } from "../offline/offlineApi";
import { syncNow } from "../config/api";
import "./offlineBanner.css";

/** One calm strip at the top: offline / changes waiting / syncing. Disappears when everything is up to date. */
export default function OfflineBanner() {
  const s = useSyncExternalStore(subscribeOffline, getOfflineState, getOfflineState);
  const [justSynced, setJustSynced] = useState(false);
  const [list, setList] = useState(null);   // the changes that could not be saved, when the person opens them

  useEffect(() => {
    const done = () => { setJustSynced(true); window.setTimeout(() => setJustSynced(false), 2500); };
    window.addEventListener("flexfit:synced", done);
    return () => window.removeEventListener("flexfit:synced", done);
  }, []);

  let text = "", tone = "info", action = null;
  if (!s.online) { text = s.pending ? `You're offline · ${s.pending} change${s.pending > 1 ? "s" : ""} saved, will sync when you're back` : "You're offline · showing your last saved data"; tone = "warn"; }
  else if (s.syncing) text = "Syncing your changes…";
  else if (s.pending) { text = `${s.pending} change${s.pending > 1 ? "s" : ""} waiting to sync`; action = <button type="button" onClick={() => syncNow()}>Sync now</button>; }
  else if (s.lastError) { text = s.lastError; tone = "warn"; }
  else if (justSynced) { text = "All changes synced ✓"; tone = "ok"; }
  const lost = s.dropped > 0;
  if (!text && !lost) return null;

  return (
    <>
      {text ? (
        <div className={`offline-banner ${tone}`} role="status" aria-live="polite">
          <span>{text}</span>
          {action}
        </div>
      ) : null}
      {lost ? (
        <div className="offline-banner warn" role="status">
          <span>{s.dropped} change{s.dropped > 1 ? "s" : ""} could not be saved.</span>
          <button type="button" onClick={async () => setList(list ? null : await getDropped())}>{list ? "Hide" : "Show"}</button>
          <button type="button" onClick={async () => { await clearDropped(); setList(null); }}>Dismiss</button>
        </div>
      ) : null}
      {lost && list ? (
        <ul className="offline-dropped" aria-label="Changes that could not be saved">
          {list.map((d, i) => <li key={i}><b>{d.label}</b> — {d.why}</li>)}
        </ul>
      ) : null}
    </>
  );
}
