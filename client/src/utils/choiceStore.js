// A short tab / view choice kept for the length of the browser tab, so a reload opens the same tab (a new visit starts fresh).
// `allowed` guards against a stale or edited value: anything not on the list falls back.
const PREFIX = "ff-ui-";

export function readChoice(key, allowed, fallback) {
  try {
    const v = sessionStorage.getItem(PREFIX + key);
    return v != null && (!allowed || allowed.includes(v)) ? v : fallback;
  } catch { return fallback; }
}

export function writeChoice(key, value) {
  try { sessionStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode: the tab still works, it just is not remembered */ }
}
