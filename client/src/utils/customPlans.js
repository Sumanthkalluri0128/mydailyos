// Personal workout plans: plans YOU make, edit and delete (the "Smart program" stays the one the server builds from your progress).
// Pure (no React, no network, no storage), so it is unit-tested with plain `node --test` (customPlans.test.js).
// A stored plan is small: { id, name, createdAt, days: [{ dow: 1..7, title, items: [{ id, name, cat, unit, sets, reps, alts?: [{ id, name }] }], warm: [{ id, name, dose }], cool: [{ id, name, dose }] }] }.
// `items` is the MAIN workout; `warm` and `cool` are the warm-up and cool-down moves (utils/planKit.js holds the library and the calorie maths).
// customToDays() turns it into the same day shape the fixed plan uses (data/workoutPlan.js), so Today, My plan, the live
// workout, History and the exercise sheet run on it unchanged. Weights step up by the same rule as the classic plan
// (hit the top of the rep range on every set -> a little heavier), because suggestNext() reads your logged history.

import { dayEstimate, kitById, templateById, templateDays } from "./planKit.js";
import { slotFor } from "./exerciseDetail.js";
import { metFor } from "./energy";

export const CUSTOM_PREFIX = "custom:";
export const CUSTOM_SOURCE = "custom"; // day.source for days built from a personal plan
export const MAX_PLANS = 12;
export const MAX_ITEMS = 20;
export const MAX_KIT = 8; // warm-up or cool-down moves per day
export const MAX_ALTS = 6; // alternatives you can keep for one exercise ("can't do this one today" -> swap in the middle of the workout)
const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const clampInt = (n, lo, hi, d) => { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const text = (s, max) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);

/** "custom:cp-abc" -> "cp-abc"; anything else -> "". */
export const customIdOf = (source) => (typeof source === "string" && source.startsWith(CUSTOM_PREFIX) ? source.slice(CUSTOM_PREFIX.length) : "");
export const sourceFor = (planId) => `${CUSTOM_PREFIX}${planId}`;

export const planId = (now = Date.now(), rnd = Math.random) => `cp-${now.toString(36)}${Math.floor(rnd() * 1296).toString(36)}`;

/** "8-12", "10", "12 - 15" -> { lo, hi, label }. Falls back to 8-12 when it cannot be read. */
export function parseReps(raw) {
  const m = String(raw == null ? "" : raw).match(/(\d{1,3})\s*(?:[-–to]+\s*(\d{1,3}))?/);
  let lo = m ? parseInt(m[1], 10) : 8, hi = m && m[2] ? parseInt(m[2], 10) : lo;
  if (!(lo >= 1)) lo = 8;
  if (!(hi >= 1)) hi = lo;
  if (hi < lo) [lo, hi] = [hi, lo];
  lo = Math.min(lo, 200); hi = Math.min(hi, 200);
  return { lo, hi, label: lo === hi ? String(lo) : `${lo}-${hi}` };
}

/** Your chosen alternatives for an exercise: [{ id, name }], no duplicates, never the exercise itself. */
export function cleanAlts(list, selfId = "") {
  const out = [], seen = new Set([selfId]);
  for (const a of Array.isArray(list) ? list : []) {
    const id = text(a && a.id, 80), name = text(a && a.name, 60);
    if (!id || !name || seen.has(id) || out.length >= MAX_ALTS) continue;
    seen.add(id); out.push({ id, name });
  }
  return out;
}
/** `{ alts: [...] }` only when there are some, so a plan with no chosen alternatives keeps exactly the shape (and the server copy) it always had. */
const altsKey = (list, selfId) => { const a = cleanAlts(list, selfId); return a.length ? { alts: a } : {}; };
/** "8-12" -> "9-13", "10" -> "11", never below 1 or above 200. Used by the + and - buttons next to the reps box. */
export function shiftReps(raw, delta) {
  const { lo, hi } = parseReps(raw);
  const a = Math.min(200, Math.max(1, lo + delta)), b = Math.min(200, Math.max(1, hi + delta));
  return a === b ? String(a) : `${a}-${b}`;
}
/** Is this text a complete reps entry ("10", "8-12", "8 - 12")? The reps box saves as you type only when it is, so typing "8-" never turns into "8". */
export const isRepsText = (t) => /^\s*\d{1,3}(\s*[-\u2013]\s*\d{1,3})?\s*$/.test(String(t == null ? "" : t));

export const emptyDays = () => SHORT.map((_, i) => ({ dow: i + 1, title: "", items: [], warm: [], cool: [] }));
const unitOf = (u) => (u === "min" || u === "sec" ? u : "reps");
const cleanKit = (list) => {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const id = text(x && x.id, 80), name = text(x && x.name, 60), dose = text(x && x.dose, 24);
    if (!id || !name || seen.has(id) || out.length >= MAX_KIT) continue;
    seen.add(id); out.push({ id, name, dose: dose || (kitById(id) ? kitById(id).dose : "1 min") });
  }
  return out;
};

export function newPlan(name, now = Date.now()) {
  return { id: planId(now), name: text(name, 40) || "My plan", createdAt: now, days: emptyDays() };
}

/** Copy of a fixed-plan style `days` array (blocks of type "sets") as an editable personal plan. */
export function planFromDays(name, days, now = Date.now()) {
  const p = newPlan(name, now);
  for (const d of days || []) {
    const slot = p.days.find((x) => x.dow === d.dow);
    if (!slot) continue;
    const items = [];
    for (const b of d.blocks || []) {
      if (b.type !== "sets") continue;
      for (const it of b.items || []) if (items.length < MAX_ITEMS && !items.some((x) => x.id === it.id)) items.push({ id: it.id, name: it.name, cat: (it.targets && it.targets[0]) || "", unit: unitOf(it.unit), sets: clampInt(it.sets, 1, 10, 3), reps: it.reps || "8-12", alts: [] });
    }
    const kit = (id) => cleanKit(((d.blocks || []).find((b) => b.id === id && b.type === "check") || { items: [] }).items.map((x) => ({ id: x.id, name: x.name, dose: x.dose })));
    if (items.length) { slot.warm = kit("warm"); slot.cool = kit("cool"); }
    slot.items = items;
    slot.title = items.length ? text(d.title, 30) : "";
  }
  return p;
}

/** Clean whatever was stored (older versions, hand edits, a bad import) so the page can never crash on it. */
export function cleanPlans(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(), out = [];
  for (const p of raw) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    const days = emptyDays();
    for (const d of Array.isArray(p.days) ? p.days : []) {
      const slot = days.find((x) => x.dow === Number(d && d.dow));
      if (!slot) continue;
      slot.title = text(d.title, 30);
      const ids = new Set();
      for (const it of Array.isArray(d.items) ? d.items : []) {
        const id = text(it && it.id, 80), name = text(it && it.name, 60);
        if (!id || !name || ids.has(id) || slot.items.length >= MAX_ITEMS) continue;
        ids.add(id);
        slot.items.push({ id, name, cat: text(it.cat, 20).toLowerCase(), unit: unitOf(it.unit), sets: clampInt(it.sets, 1, 10, 3), reps: parseReps(it.reps).label, ...altsKey(it.alts, id) });
      }
      slot.warm = cleanKit(d.warm); slot.cool = cleanKit(d.cool);
    }
    out.push({ id: p.id, name: text(p.name, 40) || "My plan", createdAt: Number(p.createdAt) || 0, days });
    if (out.length >= MAX_PLANS) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- edits (each returns a NEW array / plan)
export const addPlan = (plans, plan) => (plans.length >= MAX_PLANS ? plans : [...plans, plan]);
export const removePlan = (plans, id) => plans.filter((p) => p.id !== id);
export const renamePlan = (plans, id, name) => plans.map((p) => (p.id === id ? { ...p, name: text(name, 40) || p.name } : p));
const editPlan = (plans, id, fn) => plans.map((p) => (p.id === id ? { ...p, days: p.days.map((d) => fn(d)) } : p));

export const setDayTitle = (plans, id, dow, title) => editPlan(plans, id, (d) => (d.dow === dow ? { ...d, title: text(title, 30) } : d));
/** Adds an exercise to a day. A day never holds the same exercise twice (its sets are tracked by exercise id). */
export const addItem = (plans, id, dow, item) => editPlan(plans, id, (d) => {
  if (d.dow !== dow || d.items.length >= MAX_ITEMS || d.items.some((x) => x.id === item.id)) return d;
  return { ...d, items: [...d.items, { id: text(item.id, 80), name: text(item.name, 60), cat: text(item.cat, 20).toLowerCase(), unit: unitOf(item.unit), sets: clampInt(item.sets, 1, 10, 3), reps: parseReps(item.reps).label, ...altsKey(item.alts, text(item.id, 80)) }] };
});
const patched = (x, patch) => {
  const n = { ...x, ...(patch.sets !== undefined ? { sets: clampInt(patch.sets, 1, 10, x.sets) } : {}), ...(patch.reps !== undefined ? { reps: parseReps(patch.reps).label } : {}) };
  if (patch.alts !== undefined) { delete n.alts; Object.assign(n, altsKey(patch.alts, x.id)); }   // [] removes the key
  return n;
};
export const updateItem = (plans, id, dow, itemId, patch) => editPlan(plans, id, (d) => (d.dow !== dow ? d : { ...d, items: d.items.map((x) => (x.id !== itemId ? x : patched(x, patch))) }));
export const removeItem = (plans, id, dow, itemId) => editPlan(plans, id, (d) => (d.dow !== dow ? d : { ...d, items: d.items.filter((x) => x.id !== itemId) }));
export const moveItem = (plans, id, dow, itemId, dir) => editPlan(plans, id, (d) => {
  if (d.dow !== dow) return d;
  const i = d.items.findIndex((x) => x.id === itemId), j = i + dir;
  if (i < 0 || j < 0 || j >= d.items.length) return d;
  const items = d.items.slice(); [items[i], items[j]] = [items[j], items[i]];
  return { ...d, items };
});
export const clearDay = (plans, id, dow) => editPlan(plans, id, (d) => (d.dow === dow ? { ...d, title: "", items: [], warm: [], cool: [] } : d));

// ---- warm-up and cool-down moves. `section` is "warm" or "cool".
const sect = (s) => (s === "cool" ? "cool" : "warm");
export const addKit = (plans, id, dow, section, item) => editPlan(plans, id, (d) => {
  const key = sect(section), list = d[key] || [];
  if (d.dow !== dow || list.length >= MAX_KIT || list.some((x) => x.id === item.id)) return d;
  return { ...d, [key]: [...list, ...cleanKit([item])] };
});
export const updateKit = (plans, id, dow, section, itemId, dose) => editPlan(plans, id, (d) => (d.dow !== dow ? d : { ...d, [sect(section)]: (d[sect(section)] || []).map((x) => (x.id === itemId ? { ...x, dose: text(dose, 24) || x.dose } : x)) }));
export const removeKit = (plans, id, dow, section, itemId) => editPlan(plans, id, (d) => (d.dow !== dow ? d : { ...d, [sect(section)]: (d[sect(section)] || []).filter((x) => x.id !== itemId) }));
export const setWarmCool = (plans, id, dow, { warm, cool }) => editPlan(plans, id, (d) => (d.dow !== dow ? d : { ...d, warm: cleanKit(warm), cool: cleanKit(cool) }));
/** Copies one day (name, main workout, warm-up, cool-down) onto another day of the same plan. */
export const copyDay = (plans, id, from, to) => plans.map((p) => {
  if (p.id !== id || from === to) return p;
  const src = p.days.find((d) => d.dow === from);
  if (!src) return p;
  return { ...p, days: p.days.map((d) => (d.dow === to ? { ...d, title: src.title, items: src.items.map((x) => ({ ...x })), warm: src.warm.map((x) => ({ ...x })), cool: src.cool.map((x) => ({ ...x })) } : d)) };
});

const uniqDows = (list, from) => [...new Set((Array.isArray(list) ? list : []).map(Number))].filter((n) => n >= 1 && n <= 7 && n !== from);

/**
 * Copies or moves SOME exercises of one day onto one or many other days of the same plan.
 *   itemIds  the main-workout exercises to take; toDows  the days that receive them; mode  "copy" | "move"
 * A day never holds the same exercise twice, so one already there is skipped (not doubled). A day that is full stops at MAX_ITEMS.
 * An empty target day also gets the source day's warm-up and cool-down, so it becomes a complete training day.
 * "move" takes an exercise off the source only when it now sits on every chosen day. Returns { plans, added, skipped }.
 */
export function transferItems(plans, id, fromDow, itemIds, toDows, mode = "copy") {
  const plan = plans.find((p) => p.id === id), src = plan && plan.days.find((d) => d.dow === fromDow);
  const targets = uniqDows(toDows, fromDow), wanted = new Set(itemIds || []);
  const take = src ? src.items.filter((x) => wanted.has(x.id)) : [];
  if (!plan || !src || !take.length || !targets.length) return { plans, added: 0, skipped: 0 };
  let added = 0, skipped = 0;
  const landed = new Set(take.map((x) => x.id));
  const days = plan.days.map((d) => {
    if (!targets.includes(d.dow)) return d;
    const empty = !d.items.length && !d.warm.length && !d.cool.length;
    const items = d.items.slice();
    for (const it of take) {
      if (items.some((x) => x.id === it.id)) { skipped += 1; continue; }
      if (items.length >= MAX_ITEMS) { skipped += 1; landed.delete(it.id); continue; }
      items.push({ ...it }); added += 1;
    }
    return { ...d, items, ...(empty && items.length ? { title: d.title || src.title, warm: src.warm.map((x) => ({ ...x })), cool: src.cool.map((x) => ({ ...x })) } : {}) };
  });
  const moved = mode === "move" ? landed : new Set();
  const out = days.map((d) => (d.dow === fromDow && moved.size ? { ...d, items: d.items.filter((x) => !moved.has(x.id)), ...(d.items.every((x) => moved.has(x.id)) ? { title: "", warm: [], cool: [] } : {}) } : d));
  return { plans: plans.map((p) => (p.id === id ? { ...p, days: out } : p)), added, skipped };
}

/** Copies or moves a WHOLE day (name, main workout, warm-up, cool-down) onto one or many days. Each target day is replaced. "move" leaves the source as a rest day. */
export const transferDay = (plans, id, fromDow, toDows, mode = "copy") => plans.map((p) => {
  if (p.id !== id) return p;
  const src = p.days.find((d) => d.dow === fromDow), targets = uniqDows(toDows, fromDow);
  if (!src || !targets.length) return p;
  const clone = (d) => ({ ...d, title: src.title, items: src.items.map((x) => ({ ...x })), warm: src.warm.map((x) => ({ ...x })), cool: src.cool.map((x) => ({ ...x })) });
  return { ...p, days: p.days.map((d) => (targets.includes(d.dow) ? clone(d) : mode === "move" && d.dow === fromDow ? { ...d, title: "", items: [], warm: [], cool: [] } : d)) };
});

/** A new plan from a ready-made template (utils/planKit.js TEMPLATES): every training day already has a warm-up, a main workout and a cool-down. */
export function planFromTemplate(templateId, name, lookup = () => null, now = Date.now()) {
  const t = templateById(templateId);
  const p = newPlan(name || (t && t.name) || "My plan", now);
  for (const d of templateDays(t, lookup)) {
    const slot = p.days.find((x) => x.dow === d.dow);
    if (!slot) continue;
    slot.title = text(d.title, 30);
    slot.items = d.items.slice(0, MAX_ITEMS).map((it) => ({ id: it.id, name: it.name, cat: it.cat, unit: unitOf(it.unit), sets: clampInt(it.sets, 1, 10, 3), reps: parseReps(it.reps).label }));
    slot.warm = cleanKit(d.warm); slot.cool = cleanKit(d.cool);
  }
  return p;
}

export const trainingDays = (plan) => (plan ? plan.days.filter((d) => d.items.length) : []);

// ---------------------------------------------------------------------------------------------------------------- alternatives
const lc = (x) => String(x == null ? "" : x).toLowerCase();
const unitKind = (e) => (e && (e.unit === "min" ? "min" : e.timed || e.unit === "sec" ? "sec" : "reps"));
/**
 * Exercises you could swap in when you cannot do this one today (machine busy, a sore shoulder, no equipment): the SAME muscle group and the same kind of
 * count (reps / seconds / minutes), best match first. Ranked by the muscles it trains (shared targets), then by being a different kind of equipment
 * (the point of a swap), then bodyweight (works anywhere). `pool` = [{ id, name, cat, unit, gear, builtin }] (the picker list), `lookup(id, item)` = the
 * library record (its muscles). Never an exercise that is already on the day (`exclude`), never the exercise itself.
 */
export function suggestAlts(base, pool, lookup = () => null, exclude = [], max = 4) {
  if (!base || !Array.isArray(pool)) return [];
  const rec = lookup(base.id, base) || {};
  const cat = lc(base.cat || rec.cat), unit = unitKind({ unit: base.unit || rec.unit, timed: rec.timed });
  const targets = new Set((rec.targets || []).map(lc));
  const gear = lc(rec.kind || rec.gear);
  const slot = slotFor(base.name);                          // the movement pattern: a press swaps to a press, a pull-down to a pull, a squat to a squat
  const met = metFor(cat, base.name, unit);
  const skip = new Set([base.id, ...exclude]);
  const scored = [];
  for (const e of pool) {
    if (!e || !e.id || skip.has(e.id) || lc(e.name) === lc(base.name)) continue;
    if (unitKind(e) !== unit) continue;
    const eCat = lc(e.cat);
    const r = lookup(e.id, e) || {};
    const shared = (r.targets || []).filter((t) => targets.has(lc(t))).length;
    if (!(cat && eCat === cat) && !shared) continue;          // a different muscle group and nothing in common: not an alternative
    if (cat && eCat !== cat && shared < 2) continue;           // another group counts only when it truly overlaps (squat <-> leg press)
    const g = lc(e.gear || r.kind || r.gear);
    const sameSlot = !!slot && slotFor(e.name) === slot;
    const score = (sameSlot ? 6 : 0) + (eCat === cat ? 2 : 0) + shared * 2 + (g && gear && g !== gear ? 2 : 0) + (/bodyweight|body weight/.test(g) ? 1 : 0) + (e.builtin ? 1 : 0)
      + Math.max(0, 2 - Math.abs(metFor(eCat, e.name, unit) - met));      // about as hard as the original (a walk does not swap to burpees)
    scored.push({ e, score, sameSlot });
  }
  // the same movement first; others only to fill up when the library has too few of that movement
  const same = scored.filter((x) => x.sameSlot);
  const pickFrom = slot && same.length >= Math.min(2, max) ? same : scored;
  pickFrom.sort((a, b) => b.score - a.score || String(a.e.name).localeCompare(String(b.e.name)));
  return pickFrom.slice(0, max).map(({ e }) => ({ id: e.id, name: e.name }));
}

// ---------------------------------------------------------------------------------------------------------------- to the shared day shape
const MUSCLES = ["chest", "back", "shoulders", "arms", "core", "legs", "glutes"];

/**
 * `lookup(id, item)` returns the library exercise (with its photo, steps and alternatives) or null for an exercise the library does not know.
 * A day with no exercise is a rest day, so the week strip, the streak and Today keep working.
 */
export function customToDays(plan, lookup = () => null, bodyKg, pool = []) {   // pool: the picker list. With it, every exercise also gets automatic alternatives (same muscles), so Alternatives is never empty   // bodyKg: the real weight. day.kcal is null until it is known (the page shows "…"), never a 70 kg guess
  if (!plan) return [];
  return plan.days.map((d) => {
    const base = { n: d.dow, dow: d.dow, short: SHORT[d.dow - 1], id: `${plan.id}-d${d.dow}`, source: CUSTOM_SOURCE, planId: plan.id, level: "Your plan" };
    if (!d.items.length) {
      return {
        ...base, title: d.title || "Rest", kind: "rest", minutes: "10–20", kcal: 60, focus: "Recovery", muscles: ["mobility"],
        blocks: [{ id: "reset", type: "check", title: "Rest day", items: [
          { id: `${plan.id}-r${d.dow}a`, name: "Full rest", dose: "today", targets: ["mobility"], fig: "", slot: "", steps: ["Rest is when your body adapts."], avoid: "", alts: [], kind: "" },
          { id: `${plan.id}-r${d.dow}b`, name: "Light walk (optional)", dose: "5–10 min", targets: ["mobility"], fig: "", slot: "", steps: ["Easy pace, no tracking."], avoid: "", alts: [], kind: "" },
        ] }],
      };
    }
    const targets = new Set();
    const dayIds = d.items.map((x) => x.id);
    const altOf = (a, note, it) => { const r = lookup(a.id, a) || {}; return { id: a.id, name: a.name, note, fig: r.fig || r.id || "", alt: true, parent: it.id, steps: r.steps || [], avoid: r.avoid || "", targets: r.targets, kind: r.kind || "", slot: r.slot || "", bw: !!r.bw, timed: !!r.timed, perSide: !!r.perSide, unit: r.unit || "" }; };
    const items = d.items.map((it) => {
      const lib = lookup(it.id, it) || {};
      // alternatives: the ones you chose, then the library's own for this exercise, then automatic ones (same muscles) until there are 4
      const altList = [];
      const addAlt = (a) => { if (a && a.id && a.id !== it.id && altList.length < 6 && !altList.some((x) => x.id === a.id)) altList.push(a); };
      for (const a of it.alts || []) addAlt(altOf(a, "Your alternative", it));
      for (const a of lib.alts || []) addAlt({ ...a });
      if (altList.length < 4 && pool.length) for (const a of suggestAlts(it, pool, lookup, dayIds, 4)) { if (altList.length >= 4) break; addAlt(altOf(a, "Same muscles", it)); }
      const r = parseReps(it.reps);
      const t = (lib.targets && lib.targets.length ? lib.targets : ["core"]).slice();
      t.forEach((x) => targets.add(x));
      return {
        id: it.id, name: it.name, cat: it.cat || lib.cat || "", sets: it.sets, reps: r.label, repsMin: r.lo, repsMax: r.hi, rest: lib.rest || 75,
        targets: t, helpers: lib.helpers || [], kind: lib.kind || "", fig: lib.fig || (lib.id || ""), slot: lib.slot || "",
        main: false, // never "+1 set from week 5": a personal plan keeps exactly the sets you chose
        bw: !!lib.bw, timed: !!lib.timed, perSide: !!lib.perSide, unit: lib.unit || "", // (these four were swallowed by the comment above: plank ran as reps, bodyweight moves asked for kg)
        steps: lib.steps || [], avoid: lib.avoid || "", optional: false, alts: altList,
      };
    });
    const muscles = MUSCLES.filter((m) => targets.has(m));
    const est = dayEstimate(d, bodyKg, lookup);
    // warm-up and cool-down are tick-off blocks (the same shape the classic plan uses), so Today and the live workout show them with steps
    const checks = (list, prefix) => list.map((k) => { const lib = kitById(k.id) || {}; return { id: `${plan.id}-${prefix}-${k.id}`, name: k.name, dose: k.dose, met: lib.met, targets: ["mobility"], fig: "", slot: "", steps: lib.steps || [], avoid: "", alts: [], kind: "" }; });
    const blocks = [];
    if (d.warm.length) blocks.push({ id: "warm", type: "check", title: "Warm-up", minutes: `${Math.max(1, est.warmMin)} min`, items: checks(d.warm, "w") });
    blocks.push({ id: "main", type: "sets", title: "Main workout", items });
    if (d.cool.length) blocks.push({ id: "cool", type: "check", title: "Cool-down", minutes: `${Math.max(1, est.coolMin)} min`, items: checks(d.cool, "c") });
    return {
      ...base, title: d.title || `Day ${d.dow}`, kind: "strength", minutes: `${Math.max(10, est.totalMin)}`, kcal: est.totalKcal,
      focus: muscles.length ? muscles.map((m) => m[0].toUpperCase() + m.slice(1)).join(", ") : "Full body", muscles: muscles.length ? muscles : ["core"],
      blocks,
    };
  });
}
