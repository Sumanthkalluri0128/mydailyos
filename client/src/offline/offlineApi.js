// Offline support for the website, in three parts:
//   1. READS: every successful GET is saved for the signed-in person; with no connection the saved copy is returned instead
//      (so pages open with the last known data instead of an error).
//   2. WRITES: creating a water / food / exercise / steps / weight / task entry while offline is saved in a queue (with a
//      client id, so a retry can never create a duplicate) and sent automatically when the connection returns. Edits (PATCH / PUT) and
//      deletes of the same things are queued too, in order. An edit of something created offline (id "local:<clientId>") is folded into
//      its waiting create, or sent with the real id once the create has been accepted; a delete of it cancels the create.
//      Anything the server refuses for good, or that waited too long, is NOT discarded silently: it is kept in a list the person can read (getDropped).
//   3. STATE: a tiny store the offline banner subscribes to (offline? how many changes are waiting? syncing?).
// Everything is scoped to the signed-in email, so one person's saved data is never shown to, or sent as, another person.
import { kvGet, kvSet, kvDel, kvKeys } from "./kv";
import { currentOwner } from "../utils/cacheOwner";

// Optional hook for the health telemetry (set from main.jsx), kept out of this file so it stays free of config imports.
let telemetry = () => {};
export const setTelemetry = (fn) => { telemetry = typeof fn === "function" ? fn : () => {}; };

const CACHE_PREFIX = "get:";
const QUEUE_KEY = "queue";
const IDMAP_KEY = "idmap";       // client id -> the id the server gave it (so a later edit of an item created offline reaches the right row)
const DROPPED_KEY = "dropped";   // changes that could not be saved, kept so the person can see them
const MAX_QUEUE = 200;
const MAX_AGE_MS = 7 * 24 * 3600 * 1000; // a queued change older than a week is dropped rather than replayed blindly

// Creates that are safe to replay: each carries a clientId and the server ignores a repeat of the same id.
const QUEUEABLE = [
  /^\/api\/water$/, /^\/api\/food-logs$/, /^\/api\/activities\/logs$/, /^\/api\/health-logs$/,
  /^\/api\/weight$/, /^\/api\/tasks$/, /^\/api\/habits\/logs$/,
  /^\/api\/body-plan\/session$/, // a finished workout: the server ignores a repeat of the same clientId
  // meal planner: eating a planned item (one item at a time, so a replay can never log something twice) and adding to the plan
  /^\/api\/meal-plans\/[^/]+\/log$/, /^\/api\/meal-plans$/,
  // coach: today's check-in (one row per day, saving again replaces it) and an "Apply" tap. The tap carries the id of the suggestion the person saw,
  // so after a delay the server applies it only if it is still the same suggestion; otherwise it answers 409 and the queue drops it.
  /^\/api\/coach\/readiness$/, /^\/api\/coach\/weekly\/apply$/,
];
const pathOf = (url) => { try { return new URL(url, window.location.origin).pathname; } catch { return ""; } };
// Edits and deletes of the same resources (food logs, water, weight, tasks, activity logs, meal-plan items). Habit logs are one row per habit and day, saved again with a POST
// (the server has no edit or delete route for them), so they are covered by the creates above.
const MEAL_PLAN_WORDS = "templates|log-day|copy-week|shopping-list|auto|lock|clear|view|habits|context";
const EDITABLE = [
  /^\/api\/food-logs\/[^/]+$/, /^\/api\/water\/[^/]+$/, /^\/api\/weight\/(?!scales\/)[^/]+$/,
  /^\/api\/tasks\/[^/]+(\/toggle)?$/, /^\/api\/activities\/logs\/[^/]+$/,
  new RegExp(`^/api/meal-plans/(?!(?:${MEAL_PLAN_WORDS})(?:/|$))[^/]+$`),
];
const EDIT_METHODS = new Set(["PATCH", "PUT", "DELETE"]);
export const isQueueable = (method, url) => {
  const m = String(method).toUpperCase(); const p = pathOf(url);
  if (m === "POST") return QUEUEABLE.some((r) => r.test(p));
  return EDIT_METHODS.has(m) && EDITABLE.some((r) => r.test(p));
};
const LOCAL_RE = /local:([A-Za-z0-9_-]+)/;
const localIdOf = (url) => { const m = String(url).match(LOCAL_RE); return m ? m[1] : null; };
const clientIdOf = (op) => { try { return JSON.parse(op.body || "{}").clientId || null; } catch { return null; } };
const newId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// ---------------------------------------------------------------- state for the banner
let state = { online: typeof navigator === "undefined" ? true : navigator.onLine, pending: 0, syncing: false, lastError: "", dropped: 0 };
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const getOfflineState = () => state;
export const subscribeOffline = (l) => { listeners.add(l); return () => listeners.delete(l); };

// ---------------------------------------------------------------- read cache
const cacheKey = (owner, url) => `${CACHE_PREFIX}${owner}|${url}`;

export async function saveGet(url, data) {
  const owner = currentOwner();
  if (!owner) return;
  await kvSet(cacheKey(owner, url), { at: Date.now(), data });
}

export async function savedGet(url) {
  const owner = currentOwner();
  if (!owner) return null;
  return kvGet(cacheKey(owner, url));
}

// ---------------------------------------------------------------- write queue
async function readQueue() { return (await kvGet(QUEUE_KEY)) || []; }
async function writeQueue(q) { await kvSet(QUEUE_KEY, q); set({ pending: q.filter((x) => x.owner === currentOwner()).length }); }

const describe = (op) => (op.meta && op.meta.label) || `${op.method} ${pathOf(op.url).replace(/^\/api\//, "")}`;

/** Changes that could not be saved (kept until the person dismisses them), newest first. */
export async function getDropped() { const owner = currentOwner(); return ((await kvGet(DROPPED_KEY)) || []).filter((d) => d.owner === owner); }
export async function clearDropped() {
  const owner = currentOwner();
  const rest = ((await kvGet(DROPPED_KEY)) || []).filter((d) => d.owner !== owner);
  await kvSet(DROPPED_KEY, rest); set({ dropped: 0 });
}
async function recordDropped(owner, ops) {
  if (!ops.length) return;
  const all = (await kvGet(DROPPED_KEY)) || [];
  const add = ops.map(({ op, why }) => ({ owner, label: describe(op), method: op.method, url: pathOf(op.url), why, at: Date.now(), queuedAt: op.at }));
  const next = [...add, ...all].slice(0, 100);
  await kvSet(DROPPED_KEY, next);
  set({ dropped: next.filter((d) => d.owner === owner).length });
}

export async function enqueue({ method, url, body, meta }) {
  const owner = currentOwner();
  if (!owner) return false;
  const m = String(method).toUpperCase();
  const q = await readQueue();
  if (q.length >= MAX_QUEUE) return false;
  let parsed = {};
  try { parsed = body ? JSON.parse(body) : {}; } catch { return false; }
  if (m === "POST" && !parsed.clientId) parsed.clientId = newId();

  // An edit / delete of something that was created offline and has not been sent yet.
  const lid = m !== "POST" ? localIdOf(url) : null;
  if (lid) {
    const idx = q.findIndex((x) => x.owner === owner && x.method === "POST" && clientIdOf(x) === lid);
    if (idx >= 0) {
      if (m === "DELETE") {   // it never reached the server: just cancel the create and anything waiting that touches it
        const keep = q.filter((x, i) => i !== idx && !(x.owner === owner && localIdOf(x.url) === lid));
        await writeQueue(keep); return true;
      }
      if ((m === "PATCH" || m === "PUT") && !/\/toggle$/.test(pathOf(url))) {   // fold the edit into the waiting create
        const create = q[idx]; q[idx] = { ...create, body: JSON.stringify({ ...JSON.parse(create.body), ...parsed, clientId: lid }) };
        await writeQueue(q); return true;
      }
    }
  }
  q.push({ id: newId(), owner, method: m, url, body: m === "DELETE" || body === undefined ? undefined : JSON.stringify(parsed), meta: meta || null, at: Date.now() });
  await writeQueue(q);
  return true;
}

async function rememberId(clientId, realId) {
  const map = (await kvGet(IDMAP_KEY)) || {};
  map[clientId] = realId;
  const keys = Object.keys(map);
  if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete map[k];
  await kvSet(IDMAP_KEY, map);
}
const realIdOf = async (clientId) => ((await kvGet(IDMAP_KEY)) || {})[clientId] || null;
/** From an accepted create's answer ({ success, <thing>: { _id } }) learn which server id belongs to the client id. */
const learnId = async (op, data) => {
  const cid = op.method === "POST" ? clientIdOf(op) : null;
  if (!cid || !data || typeof data !== "object") return;
  const doc = Object.values(data).find((x) => x && typeof x === "object" && x._id);
  if (doc && doc._id) await rememberId(cid, String(doc._id));
};

let flushing = null;
/** Sends everything that is waiting, oldest first. Stops at the first network failure; drops entries the server rejects for good. */
export function flushQueue(sender) {
  if (flushing) return flushing;
  flushing = (async () => {
    const owner = currentOwner();
    if (!owner || !navigator.onLine) return { sent: 0, dropped: 0 };
    set({ syncing: true, lastError: "" });
    let sent = 0, dropped = 0;
    try {
      let q = await readQueue();
      const gone = [];   // changes that will never be sent: kept in the "could not be saved" list, never discarded silently
      q = q.filter((x) => { if (Date.now() - x.at < MAX_AGE_MS) return true; if (x.owner === owner) gone.push({ op: x, why: "it waited more than a week and could be out of date" }); else return true; return false; });
      const aged = gone.length;
      const keep = [];
      let stop = false, staleCoach = 0;
      for (let op of q) {
        if (stop || op.owner !== owner) { keep.push(op); continue; } // another person's changes wait for them to sign in
        // an edit / delete of something created offline: use the real id once the create has been accepted
        const lid = op.method !== "POST" ? localIdOf(op.url) : null;
        if (lid) {
          const real = await realIdOf(lid);
          if (real) op = { ...op, url: op.url.replace(`local:${lid}`, real) };
          else if (q.some((x) => x.owner === owner && x.method === "POST" && clientIdOf(x) === lid)) { keep.push(op); continue; }   // its create is still ahead of it (it was kept after a failure)
          else { gone.push({ op, why: "the item it belongs to was never saved" }); dropped++; continue; }
        }
        let res;
        try { res = await sender(op); } catch { stop = true; keep.push(op); telemetry({ syncFailed: 1 }); continue; }
        if (res.ok) { sent++; if (res.data) await learnId(op, res.data); }
        else if (res.status === 401 || res.status === 429 || res.status >= 500) { stop = true; keep.push(op); if (res.status >= 500) telemetry({ syncFailed: 1 }); }
        else if (op.method === "DELETE" && res.status === 404) { sent++; }   // already gone (deleted on another device): the wanted result
        else { dropped++; gone.push({ op, why: res.message || (res.status === 404 ? "it no longer exists" : res.status === 409 ? "it changed somewhere else" : "the server did not accept it") }); if (res.status === 409 && pathOf(op.url) === "/api/coach/weekly/apply") staleCoach++; } // 400/404/409...: the server will never accept it, replaying would loop forever
      }
      await recordDropped(owner, gone);
      if (aged && !dropped) set({ lastError: `${aged} offline change${aged > 1 ? "s" : ""} waited more than a week and could not be saved.` });
      await writeQueue(keep);
      if (dropped) telemetry({ writesDropped: dropped });
      if (dropped) {
        // Say WHY when we know: a coach tap that waited offline is refused when the coach has a newer suggestion by then (never applied blindly).
        const other = dropped - staleCoach;   // the list of what was not saved is in getDropped() and shown by the banner
        const parts = [];
        if (staleCoach) parts.push("The coach has a newer suggestion, so your earlier Apply tap was not used. Please look at the new one.");
        if (other) parts.push(`${other} offline change${other > 1 ? "s" : ""} could not be saved.`);
        set({ lastError: parts.join(" ") });
      }
    } finally {
      set({ syncing: false });
    }
    if (sent) window.dispatchEvent(new Event("flexfit:synced"));
    return { sent, dropped };
  })().finally(() => { flushing = null; });
  return flushing;
}

/**
 * Cancels waiting changes of the signed-in person that `match(op)` accepts, e.g. the creation of a workout that was deleted in the meantime (left alone
 * it would replay later and bring the workout back). Waits for a replay that is running, and holds the next replay off while it works, so the queue is
 * never rewritten from a stale copy. Resolves to how many were removed.
 */
export async function dropQueued(match) {
  while (flushing) { try { await flushing; } catch { /* ignore */ } }
  let removed = 0;
  const guard = (async () => {
    const owner = currentOwner();
    if (!owner) return { sent: 0, dropped: 0 };
    const q = await readQueue();
    const keep = q.filter((op) => !(op.owner === owner && match(op)));
    removed = q.length - keep.length;
    if (removed) await writeQueue(keep);
    return { sent: 0, dropped: 0 };
  })().finally(() => { if (flushing === guard) flushing = null; });
  flushing = guard;   // a replay that starts now simply joins this, and sends nothing; the next tick sends
  await guard;
  return removed;
}

/** Changes of the signed-in person that are still waiting to be sent (oldest first), for showing them before they sync. */
export async function pendingOps() {
  const owner = currentOwner();
  return (await readQueue()).filter((x) => x.owner === owner);
}

export async function refreshPending() {
  const q = await readQueue();
  set({ pending: q.filter((x) => x.owner === currentOwner()).length, dropped: (await getDropped()).length });
}

/** Removes the saved copies and queued changes of everyone except the current person (call after a different person signs in). */
export async function purgeOthers() {
  const owner = currentOwner();
  if (!owner) return; // unknown person: delete nothing
  for (const k of await kvKeys(CACHE_PREFIX)) if (!String(k).startsWith(`${CACHE_PREFIX}${owner}|`)) await kvDel(k);
  const q = await readQueue();
  await writeQueue(q.filter((x) => x.owner === owner));
}

/** Fresh start: forget the saved copies of every read (they describe the old targets, plan and coach) but keep the write queue, the id map and the dropped list. */
export async function clearSavedReads() {
  for (const k of await kvKeys(CACHE_PREFIX)) await kvDel(k);
}

export async function wipeAll() {
  for (const k of await kvKeys(CACHE_PREFIX)) await kvDel(k);
  await kvDel(QUEUE_KEY); await kvDel(IDMAP_KEY); await kvDel(DROPPED_KEY);
  set({ pending: 0, dropped: 0 });
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => set({ online: true }));
  window.addEventListener("offline", () => set({ online: false }));
}
