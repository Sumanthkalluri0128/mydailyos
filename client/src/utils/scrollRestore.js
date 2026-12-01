// Browser side of scrollMemory.js: save the position while you scroll, put it back after a reload / back button / page refresh.
import { SCROLL_KEY, parseScroll, recordScroll, savedScrollFor, planRestore } from "./scrollMemory";

let restoring = false; // while we are putting the position back, do not save the (temporary) top position over it

function store() { try { return window.sessionStorage; } catch { return null; } }

/** Remember where this page is scrolled to. */
export function saveScrollNow(page) {
  if (restoring || !page || typeof window === "undefined") return;
  const s = store(); if (!s) return;
  try { s.setItem(SCROLL_KEY, recordScroll(parseScroll(s.getItem(SCROLL_KEY)), page, window.scrollY)); } catch { /* full or blocked: just do not remember */ }
}

/** Forget every saved position (sign-out). */
export function forgetScroll() { try { store()?.removeItem(SCROLL_KEY); } catch { /* ignore */ } }

/** The saved position for a page (0 = top). */
export function savedScroll(page) { const s = store(); try { return s ? savedScrollFor(s.getItem(SCROLL_KEY), page) : 0; } catch { return 0; } }

/** Start saving. Returns the function that stops it. getPage() says which page is open right now. */
export function installScrollSaver(getPage) {
  if (typeof window === "undefined") return () => {};
  try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch { /* ignore */ } // we do it ourselves, once the page is ready
  let timer = 0;
  const later = () => { if (timer) return; timer = window.setTimeout(() => { timer = 0; saveScrollNow(getPage()); }, 200); };
  const now = () => saveScrollNow(getPage());
  const hide = () => { if (document.visibilityState === "hidden") now(); };
  window.addEventListener("scroll", later, { passive: true });
  window.addEventListener("pagehide", now);
  document.addEventListener("visibilitychange", hide);
  return () => {
    window.removeEventListener("scroll", later); window.removeEventListener("pagehide", now);
    document.removeEventListener("visibilitychange", hide); if (timer) clearTimeout(timer);
  };
}

/**
 * Scroll to y as soon as the page is tall enough, keep it there while the layout settles, and give up the moment the
 * person scrolls themselves. Returns a function that cancels it.
 */
export function restoreScroll(target, { maxMs = 2500 } = {}) {
  if (typeof window === "undefined" || !(target > 0)) return () => {};
  restoring = true;
  const started = performance.now();
  let raf = 0, lastH = -1, stable = 0, done = false;
  const userEvents = ["wheel", "touchstart", "pointerdown", "keydown"];
  const finish = () => {
    if (done) return; done = true; restoring = false;
    if (raf) cancelAnimationFrame(raf);
    userEvents.forEach((e) => window.removeEventListener(e, finish));
  };
  userEvents.forEach((e) => window.addEventListener(e, finish, { passive: true }));
  const tick = () => {
    if (done) return;
    const docHeight = document.documentElement.scrollHeight;
    const step = planRestore({ target, docHeight, viewHeight: window.innerHeight, elapsedMs: performance.now() - started, maxMs });
    if (step.action === "wait") { raf = requestAnimationFrame(tick); return; }
    window.scrollTo({ top: step.y, left: 0, behavior: "instant" });
    if (step.action === "clamp") { finish(); return; }
    // reached: keep it there until the height has stopped changing (images and cards still loading), then stop
    stable = docHeight === lastH ? stable + 1 : 0; lastH = docHeight;
    if (stable >= 10 || performance.now() - started > maxMs + 1500) { finish(); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return finish;
}
