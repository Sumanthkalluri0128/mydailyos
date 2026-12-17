// The one-time move of tape measurements and body fat typed into the Gym log (browser storage) into the shared store (the server's HealthLog).
// Safe to run again and on several devices: each write is insert-only (a value already in the shared store is never changed) and its id is built from
// the Gym log record, so a repeat adds nothing (see runTapeMigration in utils/bodyTape.js). Nothing in the Gym log data is deleted or changed.
// Which records are already moved is remembered per account, so a record that arrives later (a restored backup, another device's sync) is moved too.
import { apiFetch } from "../config/api";
import { runTapeMigration } from "./bodyTape.js";
import { getGym, subscribeGym } from "./gymStore";
import { setTapeMigrated } from "./mainTape";
import { bindTapeOwner, refreshMainTape } from "./tapeLoader";

const doneKey = (owner) => `flexfit_tape_migrated_v1:${owner}`;
const readIds = (owner) => { try { const j = JSON.parse(localStorage.getItem(doneKey(owner)) || "null"); return new Set(Array.isArray(j && j.ids) ? j.ids : []); } catch { return new Set(); } };
const writeIds = (owner, ids, last) => { try { localStorage.setItem(doneKey(owner), JSON.stringify({ at: Date.now(), ids: [...ids], ...(last ? { last } : {}) })); } catch { /* blocked: the next run repeats the (safe) work */ } };
const hasTape = (b) => !!b && (!!b.bodyFat || Object.keys(b.sites || {}).length > 0);
const todo = (owner) => { const done = readIds(owner); return (getGym().body || []).filter((b) => hasTape(b) && !done.has(b.id)); };

let running = null;
/** Moves every Gym log record that still holds tape or body fat. Returns the counts, or null when there was nothing to do. */
export function migrateGymTape() {
  if (running) return running;
  const owner = bindTapeOwner();
  if (!owner) return Promise.resolve(null);
  const records = todo(owner);
  if (!records.length) { setTapeMigrated(true); refreshMainTape(); return Promise.resolve(null); }
  setTapeMigrated(false);
  running = (async () => {
    try {
      const post = async (w) => {
        let r;
        try { r = await apiFetch("/api/health-logs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w) }); }
        catch { throw Object.assign(new Error("network"), { status: 0 }); }
        const d = await r.json().catch(() => ({}));
        if (d && d.queued) throw Object.assign(new Error("offline"), { status: 0 });   // only waiting on this device: not done yet
        if (!r.ok) throw Object.assign(new Error(d.message || "refused"), { status: r.status });
        return d;
      };
      const result = await runTapeMigration({ records, post });
      if (!result.complete) return result;                // try again when the app opens or the connection returns
      const ids = readIds(owner); records.forEach((b) => ids.add(b.id));
      writeIds(owner, ids, { moved: result.moved, existed: result.existed, differs: result.differs, skipped: result.skipped });
      if (!todo(owner).length) setTapeMigrated(true);
      await refreshMainTape(true);
      return result;
    } finally { running = null; }
  })();
  return running;
}

/** Call once at startup: moves now, again when the connection returns, and whenever the Gym log gains a record that still holds tape (restore, sync). */
let started = false, timer = null;
export function startTapeMigration() {
  if (started) return; started = true;
  const go = () => { migrateGymTape().catch(() => {}); };
  go();
  window.addEventListener("online", go);
  subscribeGym(() => { if (timer) return; timer = setTimeout(() => { timer = null; const o = bindTapeOwner(); if (o && todo(o).length) go(); }, 1500); });
}
