// A read that has a saved copy: wait a short while for the server, then show the copy, but DO NOT give up.
// Before, the request was aborted after ~6 s; on a waking or busy free server the fresh answer was thrown away every
// time and nothing asked again, so the page kept old numbers. Now the same request keeps going, and when its answer
// lands it is saved and, if it differs from the copy, `onLate` tells the page to reload. (Same as the phone's savedRace.ts.)
const LATE = Symbol("late");
const defaultTimer = (fn, ms) => { const t = setTimeout(fn, ms); return { cancel: () => clearTimeout(t) }; };
export const sameJson = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };

/** o: { fetch, saved, waitMs, canUseSaved(e), onLate?(v), onMissed?(), same?(v, saved), timer? } -> { data, stale } */
export async function raceSaved(o) {
  const same = o.same || sameJson;
  const fresh = o.fetch();
  let handle = null;
  const late = new Promise((resolve) => { handle = (o.timer || defaultTimer)(() => resolve(LATE), o.waitMs); });
  let first;
  try { first = await Promise.race([fresh, late]); }
  catch (e) {
    handle.cancel();
    if (o.canUseSaved(e)) { if (o.onMissed) o.onMissed(); return { data: o.saved, stale: true }; }
    throw e;
  }
  if (first !== LATE) { handle.cancel(); return { data: first, stale: false }; }
  fresh.then((v) => { if (!same(v, o.saved) && o.onLate) o.onLate(v); }, () => { if (o.onMissed) o.onMissed(); });
  return { data: o.saved, stale: true };
}
