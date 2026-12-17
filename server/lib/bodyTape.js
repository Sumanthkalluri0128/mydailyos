// GENERATED from packages/shared/src/bodyTape.js. Do not edit this copy: change the source, then run: node tools/syncShared.mjs
// The ONE definition of body tape measurements and body fat: which types exist, their valid range, how the Gym log's
// sites map onto them, the US Navy body-fat estimate, which body-fat value wins, and the one-time migration plan for
// measurements that used to live only in the Gym log. Server, website and phone all use this file (see tools/syncShared.mjs).
// Framework-free: no react, no storage, no network.

/** Tape types in entry-form order. `gym` is the Gym log's old site key (null: it never had one). cm unless noted. */
const TAPE_TYPES = [
  { type: 'neck', label: 'Neck', hint: 'Just below the larynx', lo: 20, hi: 70, gym: 'neck' },
  { type: 'shoulders', label: 'Shoulders', hint: 'Around the widest point, arms relaxed', lo: 60, hi: 200, gym: 'shoulders' },
  { type: 'chest', label: 'Chest', hint: 'Across the nipple line, after breathing out', lo: 50, hi: 200, gym: 'chest' },
  { type: 'waist', label: 'Waist', hint: 'At the navel, relaxed', lo: 40, hi: 200, gym: 'waist' },
  { type: 'hips', label: 'Hips', hint: 'Widest part of the buttocks', lo: 50, hi: 200, gym: 'hips' },
  { type: 'armL', label: 'Left bicep', hint: 'Flexed or relaxed – pick one and stick to it', lo: 10, hi: 80, gym: 'bicepL' },
  { type: 'armR', label: 'Right bicep', hint: 'Same as the left', lo: 10, hi: 80, gym: 'bicepR' },
  { type: 'forearm', label: 'Forearm', hint: 'Widest part', lo: 10, hi: 60, gym: 'forearm' },
  { type: 'thighL', label: 'Left thigh', hint: 'Halfway between hip and knee', lo: 20, hi: 120, gym: 'thighL' },
  { type: 'thighR', label: 'Right thigh', hint: 'Same as the left', lo: 20, hi: 120, gym: 'thighR' },
  { type: 'calf', label: 'Calf', hint: 'Widest part', lo: 15, hi: 70, gym: 'calf' },
  // Side not set: older entries and the Body plan prompts ("do we have an arm / thigh reading at all").
  { type: 'arm', label: 'Upper arm', hint: 'Relaxed upper arm at its widest point', lo: 10, hi: 80, gym: null },
  { type: 'thigh', label: 'Thigh', hint: 'Upper thigh, just below the hip crease', lo: 20, hi: 120, gym: null },
];
const BODY_FAT = { type: 'bodyFat', label: 'Body fat', hint: 'From a scale or scan. Optional: the tape estimate is used otherwise', lo: 2, hi: 70, unit: '%' };

const TAPE_IDS = TAPE_TYPES.map((t) => t.type);
const BODY_TYPES = [...TAPE_IDS, BODY_FAT.type];          // every type the body store holds
const META = Object.fromEntries([...TAPE_TYPES.map((t) => [t.type, { ...t, unit: 'cm' }]), [BODY_FAT.type, BODY_FAT]]);
/** The fields the entry form shows by default: the 11 sites of the old Gym log body tab, in the same order. */
const FORM_TYPES = TAPE_TYPES.filter((t) => t.gym).map((t) => t.type);
/** Server-side ranges, { type: [lo, hi] }. */
const RANGES = Object.fromEntries(BODY_TYPES.map((t) => [t, [META[t].lo, META[t].hi]]));

const GYM_TO_TYPE = Object.fromEntries(TAPE_TYPES.filter((t) => t.gym).map((t) => [t.gym, t.type]));
const TYPE_TO_GYM = Object.fromEntries(TAPE_TYPES.filter((t) => t.gym).map((t) => [t.type, t.gym]));
const isBodyType = (t) => Object.prototype.hasOwnProperty.call(META, t);
const metaOf = (t) => META[t] || null;
const rangeText = (type) => { const m = META[type]; return m ? `${m.lo} to ${m.hi} ${m.unit}` : ''; };

/** Parse what a person typed ("82,5" works) for one type. { ok: true, value } or { ok: false, message }. Blank is { ok: true, value: null }. */
function parseTape(type, text) {
  const m = META[type];
  if (!m) return { ok: false, message: 'Unknown measurement.' };
  const t = String(text === undefined || text === null ? '' : text).trim().replace(',', '.');
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < m.lo || n > m.hi) return { ok: false, message: `Check ${m.label.toLowerCase()}: enter ${rangeText(type)}.` };
  return { ok: true, value: Math.round(n * 100) / 100 };
}
/** Is this already-numeric value inside the shared range? (used by the migration and the server) */
const inRange = (type, v) => { const m = META[type]; const n = Number(v); return !!m && Number.isFinite(n) && n >= m.lo && n <= m.hi; };

/** Turn typed form values { type: text } into the writes to send. Stops at the first bad field. { ok, writes } or { ok: false, message }. */
function buildTapeWrites(values, { date, nowMs = Date.now() } = {}) {
  const writes = [];
  for (const type of Object.keys(values || {})) {
    const r = parseTape(type, values[type]);
    if (!r.ok) return r;
    if (r.value === null) continue;
    writes.push({ type, date, value: r.value, source: 'manual', measuredAt: new Date(nowMs).toISOString() });
  }
  if (!writes.length) return { ok: false, message: 'Fill in at least one number.' };
  return { ok: true, writes };
}

// ------------------------------------------------------------------------------------------------ body fat
const log10 = Math.log10;
/** US Navy body-fat estimate from tape measurements. An estimate for tracking change over time, not a medical measurement.
 *  Sex not set counts as male (what the server always did). */
function navyBodyFat({ sex, heightCm, waistCm, neckCm, hipCm }) {
  const h = Number(heightCm), w = Number(waistCm), n = Number(neckCm), hip = Number(hipCm);
  if (!(h > 0 && w > 0 && n > 0)) return null;
  let bf;
  if (sex === 'female') {
    if (!(hip > 0) || w + hip - n <= 0) return null;
    bf = 495 / (1.29579 - 0.35004 * log10(w + hip - n) + 0.221 * log10(h)) - 450;
  } else {
    if (w - n <= 0) return null;
    bf = 495 / (1.0324 - 0.19077 * log10(w - n) + 0.15456 * log10(h)) - 450;
  }
  if (!Number.isFinite(bf)) return null;
  return Math.round(Math.min(60, Math.max(3, bf)) * 10) / 10;
}

/** The ONE body-fat answer. latest = { bodyFat, waist, neck, hips }, each { value, date } or undefined (the newest reading of that type).
 *  A logged body fat wins unless the tape estimate rests on a NEWER tape reading than the logged one's date. Returns { pct, source: 'logged' | 'tape', date } or null. */
function bodyFatFrom({ sex, heightCm, latest = {} } = {}) {
  const val = (x) => (x && Number.isFinite(Number(x.value)) ? Number(x.value) : null);
  const logged = val(latest.bodyFat) !== null && inRange('bodyFat', latest.bodyFat.value) ? { pct: Math.round(Number(latest.bodyFat.value) * 10) / 10, date: String(latest.bodyFat.date || '') } : null;
  const w = latest.waist, n = latest.neck, h = latest.hips;
  const pct = navyBodyFat({ sex, heightCm, waistCm: val(w), neckCm: val(n), hipCm: val(h) });
  const used = [w, n, ...(sex === 'female' ? [h] : [])].map((x) => (x && x.date ? String(x.date) : ''));
  const tapeDate = used.reduce((a, b) => (b > a ? b : a), '');
  if (logged && (pct === null || logged.date >= tapeDate)) return { pct: logged.pct, source: 'logged', date: logged.date };
  if (pct !== null) return { pct, source: 'tape', date: tapeDate };
  return null;
}

// ------------------------------------------------------------------------------------------------ the shared store's view (used by the Gym log)
/** Rows from GET /api/health-logs/body -> { byDate: { date: { sites: { gymKey: cm }, bodyFat? } }, latest: { type: { value, date } } }.
 *  Several rows for one type and day: the newest (createdAt / updatedAt) wins. Values outside the shared range are ignored. */
function buildTapeView(rows) {
  const best = new Map();
  (Array.isArray(rows) ? rows : []).forEach((r, i) => {
    const type = r && r.type, date = String((r && r.date) || '').slice(0, 10);
    if (!isBodyType(type) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !inRange(type, r.value)) return;
    const stamp = Date.parse(r.updatedAt || r.createdAt || '') || i;
    const k = `${type}|${date}`, old = best.get(k);
    if (!old || stamp >= old.stamp) best.set(k, { type, date, value: Number(r.value), stamp });
  });
  const byDate = {}, latest = {};
  for (const { type, date, value } of best.values()) {
    const d = byDate[date] || (byDate[date] = { sites: {} });
    if (type === 'bodyFat') d.bodyFat = value; else if (TYPE_TO_GYM[type]) d.sites[TYPE_TO_GYM[type]] = value;
    if (!latest[type] || date > latest[type].date) latest[type] = { value, date };
  }
  return { byDate, latest };
}
/** Gym log body records with tape and body fat taken from the shared store. Once the migration has copied the old local values
 *  (keepLocal false) they are ignored; until then (keepLocal true) a local value shows wherever the shared store has none, so nothing
 *  seems to vanish while offline. Days that only the shared store knows appear as rows with fromMain: true. */
function overlayTape(body, view, keepLocal = false) {
  const by = (view && view.byDate) || {};
  const out = [], seen = new Set();
  for (const b of body || []) {
    const d = by[b.date];
    seen.add(b.date);
    const rec = { ...b, sites: keepLocal ? { ...(b.sites || {}), ...(d ? d.sites : {}) } : d ? { ...d.sites } : {}, bodyFat: d && d.bodyFat !== undefined ? d.bodyFat : keepLocal ? b.bodyFat : undefined };
    if (rec.bodyFat === undefined) delete rec.bodyFat;
    if (rec.weightKg === undefined && rec.bodyFat === undefined && !Object.keys(rec.sites).length && !rec.note) continue;   // an old tape-only record that has been moved: nothing left to show
    out.push(rec);
  }
  for (const date of Object.keys(by)) {
    if (seen.has(date)) continue;
    const d = by[date];
    out.push({ id: `tape-${date}`, at: Date.parse(`${date}T12:00:00`) || 0, date, sites: { ...d.sites }, ...(d.bodyFat !== undefined ? { bodyFat: d.bodyFat } : {}), fromMain: true });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ one-time migration
/** Plan the move of local Gym log measurements into the shared store. Pure and repeatable: the same records always give the same
 *  writes (the id is built from the record id and type), so running it twice, or on two devices, adds nothing twice.
 *  records: [{ id, date, at, sites: { gymKey: cm }, bodyFat? }].  Returns { writes, skipped: [{ id, date, key, value, reason }] }.
 *  Each write is sent with onlyIfMissing: a value already in the shared store always wins, and the local value stays in the Gym log data. */
function planTapeMigration(records) {
  const writes = [], skipped = [];
  for (const r of Array.isArray(records) ? records : []) {
    if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''))) continue;
    const at = Number(r.at) > 0 ? Math.min(Number(r.at), Date.now()) : Date.parse(`${r.date}T12:00:00`) || Date.now();
    const items = Object.entries(r.sites || {}).map(([key, value]) => [GYM_TO_TYPE[key], key, value]);
    if (r.bodyFat !== undefined && r.bodyFat !== null) items.push(['bodyFat', 'bodyFat', r.bodyFat]);
    for (const [type, key, value] of items) {
      if (!type) { skipped.push({ id: r.id, date: r.date, key, value, reason: 'unknown site' }); continue; }
      if (!inRange(type, value)) { skipped.push({ id: r.id, date: r.date, key, value, reason: 'out of range' }); continue; }
      writes.push({ type, date: r.date, value: Number(value), source: 'manual', measuredAt: new Date(at).toISOString(), clientId: `gymtape:${String(r.id).replace(/[^\w.:-]/g, '_')}:${type}`.slice(0, 80), onlyIfMissing: true });
    }
  }
  return { writes, skipped };
}

/** The values saved for one day, by type: { waist: 89, armL: 33, bodyFat: 18 } (for filling the entry form). */
function tapeValuesOn(view, date) {
  const d = view && view.byDate && view.byDate[date];
  const out = {};
  if (!d) return out;
  for (const [key, v] of Object.entries(d.sites)) if (GYM_TO_TYPE[key]) out[GYM_TO_TYPE[key]] = v;
  if (d.bodyFat !== undefined) out.bodyFat = d.bodyFat;
  return out;
}

/** The ONE place the app keeps the shared body readings it has loaded (a tiny store; each app adds its own loader and React hook).
 *  rows: what the server last sent. pending: readings saved here that the server has not confirmed yet (offline queue), so they show at once and
 *  never twice. keepLocal is true until the migration is done AND the server's readings have been loaded, so nothing looks lost in between. */
function createTapeStore() {
  let rows = [], pending = [], loaded = false, migrated = false, state;
  const listeners = new Set();
  const stampOf = (r) => Date.parse(r.updatedAt || r.createdAt || '') || 0;
  const rebuild = () => {
    const pr = pending.map((p) => ({ type: p.type, date: p.date, value: p.value, createdAt: new Date(p.stamp).toISOString() }));
    state = { view: buildTapeView([...rows, ...pr]), loaded, migrated, keepLocal: !migrated || !loaded, pending: pending.length };
    listeners.forEach((l) => l());
  };
  rebuild();
  return {
    get: () => state,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    /** The server's list (GET /api/health-logs/body). A pending reading is dropped once the server has a row for it that is at least as new, or holds the same value. */
    setRows(next) {
      rows = Array.isArray(next) ? next : [];
      loaded = true;
      pending = pending.filter((p) => !rows.some((r) => r.type === p.type && String(r.date).slice(0, 10) === p.date && (stampOf(r) >= p.stamp || Number(r.value) === p.value)));   // confirmed: at least as new, or the same value (a phone clock running ahead of the server must not keep it pending)
      rebuild();
    },
    /** Readings just saved (or queued): shown at once. writes = what buildTapeWrites made. */
    addPending(writes) {
      for (const w of writes || []) {
        const stamp = Date.parse(w.measuredAt) || Date.now();
        pending = [...pending.filter((p) => !(p.type === w.type && p.date === w.date)), { type: w.type, date: w.date, value: Number(w.value), stamp }];
      }
      rebuild();
    },
    setMigrated(v) { migrated = !!v; rebuild(); },
    reset() { rows = []; pending = []; loaded = false; migrated = false; rebuild(); },
  };
}

/** Run the migration with an injected `post(write)` (the app's API call; it returns the server's JSON or throws an Error that may carry .status).
 *  Counts: moved (new in the shared store), existed (already there), differs (already there with another value: the shared one is kept),
 *  rejected (the server refused it for good), failed (could not reach the server: try again later), skipped (out of range, left in the Gym log).
 *  `complete` is true only when nothing failed, so the caller marks the migration done only then. Running it again does nothing new. */
async function runTapeMigration({ records, post }) {
  const { writes, skipped } = planTapeMigration(records);
  const out = { moved: 0, existed: 0, differs: 0, rejected: 0, failed: 0, skipped: skipped.length, skippedItems: skipped, complete: true };
  for (const w of writes) {
    try {
      const r = await post(w);
      if (r && r.kept === 'existing') { out.existed += 1; if (r.differs) out.differs += 1; } else out.moved += 1;
    } catch (e) {
      const st = Number(e && e.status);
      if (st >= 400 && st < 500 && st !== 401 && st !== 408 && st !== 429) out.rejected += 1;
      else { out.failed += 1; out.complete = false; if (!st || st === 401) break; }   // no connection or signed out: the rest would fail the same way
    }
  }
  return out;
}

module.exports = {
  runTapeMigration, tapeValuesOn, createTapeStore,
  TAPE_TYPES, BODY_FAT, TAPE_IDS, BODY_TYPES, FORM_TYPES, RANGES, GYM_TO_TYPE, TYPE_TO_GYM,
  isBodyType, metaOf, rangeText, parseTape, inRange, buildTapeWrites,
  navyBodyFat, bodyFatFrom, buildTapeView, overlayTape, planTapeMigration,
};
