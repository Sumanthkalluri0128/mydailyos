// "Refresh this page": fetch this page's data again WITHOUT reloading the app. The page is rebuilt in place and the scroll position put back.
import { restoreScroll } from "./scrollRestore";

let count = 0;
const listeners = new Set();
export const subscribeRefresh = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const refreshCount = () => count;

export function refreshThisPage() {
  const y = typeof window !== "undefined" ? window.scrollY : 0;
  count += 1;
  listeners.forEach((fn) => fn());                 // pages inside the tab boundary start over (and so fetch again)
  try { window.dispatchEvent(new Event("ff:refresh")); } catch { /* ignore */ } // Home and the app-level numbers fetch again
  restoreScroll(y);                                 // the rebuilt page is short for a moment: wait, then go back to where you were
}
