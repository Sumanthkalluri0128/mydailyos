// "Stay where I was" for reloads. Pure rules (no window, no storage) so they are tested with plain node.
// The position is kept per page in sessionStorage: it survives a reload and a back/forward, but not a closed tab.

export const SCROLL_KEY = "ff_scroll_v1";
export const SCROLL_VERSION = 1;               // bump when page layouts change a lot: old positions are then ignored
export const SCROLL_TTL_MS = 6 * 60 * 60 * 1000; // a position older than this opens at the top
const MAX_PAGES = 25;

/** The saved map { page: { y, at } } from raw storage text. Anything wrong, old or from another version is dropped. */
export function parseScroll(raw, now = Date.now()) {
  try {
    const v = JSON.parse(raw || "null");
    if (!v || v.v !== SCROLL_VERSION || typeof v.pages !== "object" || !v.pages) return {};
    const out = {};
    for (const [page, p] of Object.entries(v.pages)) {
      if (!p || typeof p.y !== "number" || typeof p.at !== "number" || !Number.isFinite(p.y)) continue;
      if (now - p.at > SCROLL_TTL_MS || now < p.at - 60_000) continue;
      out[page] = { y: Math.max(0, Math.round(p.y)), at: p.at };
    }
    return out;
  } catch { return {}; }
}

/** Text to store after recording this page's position. A position of (almost) the top is stored as "forget", so it never fights the normal open-at-top. */
export function recordScroll(map, page, y, now = Date.now()) {
  const pages = { ...(map || {}) };
  if (!page) return JSON.stringify({ v: SCROLL_VERSION, pages });
  if (!Number.isFinite(y) || y < 24) delete pages[page];
  else pages[page] = { y: Math.round(y), at: now };
  const keep = Object.entries(pages).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_PAGES);
  return JSON.stringify({ v: SCROLL_VERSION, pages: Object.fromEntries(keep) });
}

/** Where to put the page back to, or 0. */
export function savedScrollFor(raw, page, now = Date.now()) {
  const p = parseScroll(raw, now)[page];
  return p ? p.y : 0;
}

/**
 * One step of "wait until the page is tall enough, then scroll". Pages load their data after they open, so right after a
 * reload the page is short and the browser would clamp us to the top. We wait until the target can be reached;
 * if it never can (the list got shorter), after maxMs we go to the nearest valid spot (the bottom).
 */
export function planRestore({ target, docHeight, viewHeight, elapsedMs, maxMs = 2500 }) {
  const maxY = Math.max(0, docHeight - viewHeight);
  if (maxY >= target - 2) return { action: "apply", y: target };
  if (elapsedMs >= maxMs) return { action: "clamp", y: maxY };
  return { action: "wait", y: 0 };
}
