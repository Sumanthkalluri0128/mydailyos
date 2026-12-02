// Refetch when the person comes back: the tab becomes visible again, or the browser goes back online.
// It reuses the existing "ff:refresh" event (App.jsx and the cards already reload on it), at most once per `minGapMs`, so flipping between tabs is cheap.
export const RETURN_REFETCH_MS = 20_000;

/** Pure throttle: returns a function that says whether a refetch should run now, and remembers when it last did. */
export function makeThrottle(minGapMs = RETURN_REFETCH_MS, now = () => Date.now()) {
  let last = -Infinity;
  return (force = false) => {
    const t = now();
    if (!force && t - last < minGapMs) return false;
    last = t;
    return true;
  };
}

/**
 * Starts listening. `doc` / `win` / `fire` are injectable for tests. Returns a stop function.
 * visibilitychange (visible) and "online" both refetch; "online" ignores the throttle once, because the screen may be showing a failed load.
 */
export function startReturnRefetch({ doc = typeof document !== "undefined" ? document : null, win = typeof window !== "undefined" ? window : null, fire = () => win && win.dispatchEvent(new Event("ff:refresh")), now = () => Date.now(), minGapMs = RETURN_REFETCH_MS } = {}) {
  if (!doc || !win) return () => {};
  const ok = makeThrottle(minGapMs, now);
  const onVisible = () => { if (doc.visibilityState === "visible" && ok()) fire("visible"); };
  const onOnline = () => { if (ok(true)) fire("online"); };
  doc.addEventListener("visibilitychange", onVisible);
  win.addEventListener("online", onOnline);
  return () => { doc.removeEventListener("visibilitychange", onVisible); win.removeEventListener("online", onOnline); };
}
