// Cleans a person's own workout plans (the same rules as client/src/utils/customPlans.js `cleanPlans`, so the server never stores what the web would drop)
// and turns the exercise ids into the phone's ids for the phone. Pure: no database, unit-tested.
const { canonicalLiftId } = require('./liftIds');

const MAX_PLANS = 12, MAX_ITEMS = 20, MAX_KIT = 8, MAX_ALTS = 6;
const text = (s, max) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
const clampInt = (n, lo, hi, d) => { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const unitOf = (u) => (u === 'min' || u === 'sec' ? u : 'reps');

function repsLabel(raw) {
  const m = String(raw == null ? '' : raw).match(/(\d{1,3})\s*(?:[-–to]+\s*(\d{1,3}))?/);
  let lo = m ? parseInt(m[1], 10) : 8, hi = m && m[2] ? parseInt(m[2], 10) : lo;
  if (!(lo >= 1)) lo = 8;
  if (!(hi >= 1)) hi = lo;
  if (hi < lo) [lo, hi] = [hi, lo];
  lo = Math.min(lo, 200); hi = Math.min(hi, 200);
  return lo === hi ? String(lo) : `${lo}-${hi}`;
}

/** The alternatives a person chose for an exercise ([{ id, name }]), the same rules as the web's cleanAlts; the key is only there when there are some. */
function altsKey(list, selfId) {
  const out = [], seen = new Set([selfId]);
  for (const a of Array.isArray(list) ? list : []) {
    const id = text(a && a.id, 80), name = text(a && a.name, 60);
    if (!id || !name || seen.has(id) || out.length >= MAX_ALTS) continue;
    seen.add(id); out.push({ id, name });
  }
  return out.length ? { alts: out } : {};
}

function cleanKit(list) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const id = text(x && x.id, 80), name = text(x && x.name, 60), dose = text(x && x.dose, 24);
    if (!id || !name || seen.has(id) || out.length >= MAX_KIT) continue;
    seen.add(id); out.push({ id, name, dose: dose || '1 min' });
  }
  return out;
}

function cleanPlans(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(), out = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    const days = [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, title: '', items: [], warm: [], cool: [] }));
    for (const d of Array.isArray(p.days) ? p.days : []) {
      const slot = days.find((x) => x.dow === Number(d && d.dow));
      if (!slot) continue;
      slot.title = text(d.title, 30);
      const ids = new Set();
      for (const it of Array.isArray(d.items) ? d.items : []) {
        const id = text(it && it.id, 80), name = text(it && it.name, 60);
        if (!id || !name || ids.has(id) || slot.items.length >= MAX_ITEMS) continue;
        ids.add(id);
        slot.items.push({ id, name, cat: text(it.cat, 20).toLowerCase(), unit: unitOf(it.unit), sets: clampInt(it.sets, 1, 10, 3), reps: repsLabel(it.reps), ...altsKey(it.alts, id) });
      }
      slot.warm = cleanKit(d.warm); slot.cool = cleanKit(d.cool);
    }
    out.push({ id: p.id, name: text(p.name, 40) || 'My plan', createdAt: Number(p.createdAt) || 0, days });
    if (out.length >= MAX_PLANS) break;
  }
  return out;
}

/** 'auto' | 'classic' | 'custom:<id>' or '' when it is none of those. */
const cleanSource = (s) => (/^(auto|classic|custom:[A-Za-z0-9_-]{1,40})$/.test(String(s || '')) ? String(s) : '');

/** For the phone: exercise ids the web and the phone name differently become the phone's id (the same table the lift tracker uses). */
function forPhone(plans) {
  return plans.map((p) => ({ ...p, days: p.days.map((d) => ({ ...d, items: d.items.map((it) => ({ ...it, id: canonicalLiftId(it.id), ...(it.alts ? { alts: it.alts.map((a) => ({ ...a, id: canonicalLiftId(a.id) })) } : {}) })) })) }));
}

module.exports = { MAX_PLANS, cleanPlans, cleanSource, forPhone };
