// ONE source for body weight: the weight you log on the main Weight page / Home (plus your profile weight as a fallback).
// App.jsx feeds this store whenever the main weight changes. The Gym log, Exercise and Workout plans READ it; none of them
// has its own weight box any more, so a weight can never disagree between screens.
import { useMemo, useSyncExternalStore } from "react";
import { isValidWeightKg } from "./weightRange.js";
import { overlayTape } from "./bodyTape.js";
import { getMainTape, useMainTape } from "./mainTape";

let state = { points: [], profileKg: null };
const listeners = new Set();
const num = (v) => (isValidWeightKg(v) ? Number(v) : null);

/** logs: the main weight history ([{ date, weightKg, createdAt? }]); profileKg: profile.currentWeightKg. */
export function setMainWeight({ logs, profileKg } = {}) {
  const byDate = new Map();
  (Array.isArray(logs) ? logs : []).forEach((l, i) => {
    const kg = num(l && l.weightKg), date = l && String(l.date || "").slice(0, 10);
    if (kg === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const stamp = Date.parse(l.createdAt || l.updatedAt || "") || i;   // several readings on one day: the latest one wins
    const old = byDate.get(date);
    if (!old || stamp >= old.stamp) byDate.set(date, { date, weightKg: kg, stamp });
  });
  const points = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map(({ date, weightKg }) => ({ date, weightKg }));
  const next = { points, profileKg: num(profileKg) };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.forEach((l) => l());
}
export const getMainWeight = () => state;
export function subscribeMainWeight(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function useMainWeight() { return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state); }

/** The main weight for a date: latest reading on or before it, else the earliest after it, else the profile weight, else null. */
export function mainKgOn(date, s = state) {
  const p = s.points;
  if (p.length) { let best = null; for (const x of p) if (x.date <= date) best = x; return (best || p[0]).weightKg; }
  return s.profileKg;
}
/** Today's main weight (the latest reading), or null when none is known. */
export const mainKgNow = (s = state) => (s.points.length ? s.points[s.points.length - 1].weightKg : s.profileKg);

/** Gym log body records with the weight taken ONLY from the main weight, and tape measurements and body fat taken ONLY from the shared body store
 *  (once the one-time migration has copied them). Weights typed into the Gym log in the past are ignored.
 *  Days that only have a main weight appear as read-only rows (fromMain: true). Nothing is written to the gym store. */
export function overlayBody(body, s = state, today, tape = getMainTape()) {
  const pts = s.points.length || s.profileKg == null ? s.points : [{ date: today || new Date().toISOString().slice(0, 10), weightKg: s.profileKg }];
  const w = new Map(pts.map((p) => [p.date, p.weightKg]));
  const out = [];
  for (const b of body || []) {
    const kg = w.get(b.date);
    const rec = { ...b, weightKg: kg };
    if (kg !== undefined) w.delete(b.date);
    if (rec.weightKg === undefined && !rec.bodyFat && !Object.keys(rec.sites || {}).length && !rec.note) continue;   // an old weight-only record: nothing left once its own weight is ignored
    out.push(rec);
  }
  for (const [date, kg] of w) out.push({ id: `main-${date}`, at: Date.parse(`${date}T12:00:00`) || 0, date, weightKg: kg, sites: {}, fromMain: true });
  return overlayTape(out, tape.view, tape.keepLocal);   // tape and body fat come from the shared store the same way (utils/mainTape.js)
}
export function useMainBody(body) {
  const m = useMainWeight();
  const t = useMainTape();
  return useMemo(() => overlayBody(body, m, undefined, t), [body, m, t]);
}
