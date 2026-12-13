import { API_URL } from "../config";
import { getToken, isSignedIn, endSession, requestExtras } from "../auth/session";
import { beginRequest, endRequest } from "../utils/netActivity";
import { enqueue, flushQueue, isQueueable, saveGet, savedGet, refreshPending, purgeOthers, wipeAll } from "../offline/offlineApi";
import { runWithRetry, planFor, isWakingFailure, canUseSavedCopy } from "../utils/requestPolicy";
import { createServerWake } from "../utils/serverWake";
import { raceSaved } from "../utils/savedRace";
import { SAVED_TIMEOUT_MS } from "../utils/requestPolicy";
import { countsAsChange, createChangeWatch } from "../utils/syncVersion";

/** The ONE /api/health check. The banner reads its state; nothing else pings. Overlapping callers share it; no new check within 20 s unless forced. */
export const serverWake = createServerWake({
  isOnline: () => navigator.onLine,
  ping: async (signal) => {
    const ctl = new AbortController();
    const abort = setTimeout(() => ctl.abort(), 70000);
    const watch = setInterval(() => { if (signal.aborted) ctl.abort(); }, 500); // a real request already proved the server awake: stop waiting
    try { return (await fetch(`${API_URL}/api/health`, { cache: "no-store", signal: ctl.signal })).ok; }
    catch { return false; }
    finally { clearTimeout(abort); clearInterval(watch); }
  },
});
export const warmUp = (force = false) => serverWake.warmUp(force);
warmUp(); // the page waking the server as it opens, before the first real request

/** Counts this page's own writes so a change made on the phone can be told apart (utils/syncVersion.js). */
export const changeWatch = createChangeWatch();
// Reads left on a saved copy with no fresh answer: the page reloads once the server answers again (see startChangeWatch).
let missedFresh = false;
let lastRefreshAt = 0;
const fireRefresh = () => { lastRefreshAt = Date.now(); try { window.dispatchEvent(new Event("ff:refresh")); } catch { /* ignore */ } };
let lateTimer = null;
// A late answer differs from the saved copy shown: reload what is on screen (once, however many answers land together).
const refreshSoon = () => { if (lateTimer) return; lateTimer = setTimeout(() => { lateTimer = null; fireRefresh(); }, 300); };

export function clearSession() {
  changeWatch.reset();
  endSession();
  localStorage.removeItem("mydailyos_user");
  // The saved dashboard copy belongs to the person who just left. Their queued offline changes stay (tagged with their
  // email) so they are still sent if the same person signs back in.
  localStorage.removeItem("mydailyos_dash_v1");
  localStorage.removeItem("flexfit_gymsync_v1"); // what was sent from the gym log belongs to that account
  try { sessionStorage.removeItem("ff_scroll_v1"); } catch { /* ignore */ } // saved scroll positions belong to the person who left
}

/** Sign-out on purpose: nothing of this person stays in the browser. */
export async function signOutCompletely() {
  clearSession();
  await wipeAll();
}

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...extra } });

function buildRequest(input, options) {
  const token = isSignedIn() ? getToken() || "cookie" : null;      // truthy = someone is signed in (the cookie itself is invisible to scripts)
  const extras = requestExtras();
  const headers = new Headers(options.headers || {});
  for (const [k, v] of Object.entries(extras.headers || {})) headers.set(k, v);
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token && token !== "cookie") headers.set("Authorization", `Bearer ${token}`);
  const url = typeof input === "string" && input.startsWith("/") ? `${API_URL}${input}` : input;
  return { url, init: { ...options, headers, ...(extras.credentials ? { credentials: extras.credentials } : {}) }, token };
}

async function apiFetchInner(input, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const { url, init, token } = buildRequest(input, options);
  const isApi = typeof url === "string" && url.startsWith(API_URL);

  // New entries get a client id so that a retry (after a lost response or an offline replay) can never create a duplicate.
  if (isApi && method === "POST" && isQueueable(method, url) && init.body) {
    try {
      const b = JSON.parse(init.body);
      if (b && typeof b === "object" && !b.clientId) { b.clientId = `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; init.body = JSON.stringify(b); }
    } catch { /* not JSON: leave as is */ }
  }

  // Never wait forever, and never wait long for numbers that are already on screen:
  //   * a read with a saved copy waits ~6 s, then the saved copy is shown;  * a read without one waits up to 45 s (a sleeping free server) and is retried on a
  //   timeout, a dropped connection or 502/503/504, inside ONE total cap (utils/requestPolicy.js);  * a write waits 20 s and gets ONE attempt: a stopped write is kept
  //   on this device and sent again later (every entry has a clientId, so a late answer can never create a duplicate).
  const wantsSaved = isApi && method === "GET" && !!token;
  const saved = wantsSaved ? await savedGet(url) : null;
  const plan = planFor(method, !!saved);
  if (!saved) plan.firstTimeoutMs = method === "GET" ? 45000 : 20000;   // the web's long timeouts (a sleeping free server); with a saved copy it stays ~6 s
  if (init.signal) plan.tries = 1;                                      // the caller can cancel this request itself: a cancel is not a failure to retry
  const sendWithRetry = (retryPlan) => runWithRetry({ ...retryPlan, once: async (timeoutMs) => {
    const opts = { ...init };
    let timer = null;
    if (isApi && !init.signal && typeof AbortController !== "undefined") {
      const ctl = new AbortController(); opts.signal = ctl.signal;
      timer = setTimeout(() => ctl.abort(), timeoutMs);
    }
    try {
      const r = await fetch(url, opts);
      if (isApi && method === "GET" && isWakingFailure({ status: r.status })) throw { status: r.status, response: r }; // 502/503/504: the server is still waking
      return r;
    } catch (e) {
      if (e && e.response) throw e;
      throw { network: true, timeout: !!(e && e.name === "AbortError"), cause: e };
    } finally { if (timer) clearTimeout(timer); }
  } });
  const savedResponse = () => json(saved.data, 200, { "X-FlexFit-Offline": "1", "X-FlexFit-Saved-At": String(saved.at) });

  // A saved copy is on hand: nobody waits more than ~6 s, but the request is NOT given up on. Its answer is still saved and,
  // when it differs from what was shown, the page reloads (utils/savedRace.js). Known-offline: the copy at once.
  if (saved && method === "GET" && !init.signal) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) { missedFresh = true; return savedResponse(); }
    const longPlan = planFor(method, false); longPlan.firstTimeoutMs = 45000;
    const r = await raceSaved({
      fetch: async () => {
        let resp;
        try { resp = await sendWithRetry(longPlan); } catch (failure) { if (failure && failure.response) resp = failure.response; else throw failure; }
        if (isWakingFailure({ status: resp.status })) throw { status: resp.status, timeout: true };
        serverWake.markUp();
        if (resp.status === 401 && token) { clearSession(); window.dispatchEvent(new Event("mydailyos:unauthorized")); }
        let data; if (resp.ok) { try { data = await resp.clone().json(); await saveGet(url, data); } catch { data = undefined; } }
        return { resp, data };
      },
      saved: saved.data,
      waitMs: SAVED_TIMEOUT_MS,
      canUseSaved: (e) => canUseSavedCopy(e),
      same: (v, savedData) => !v.resp.ok || v.data === undefined || JSON.stringify(v.data) === JSON.stringify(savedData),
      onLate: () => refreshSoon(),
      onMissed: () => { missedFresh = true; },
    });
    return r.stale ? savedResponse() : r.data.resp;
  }

  let response; let timedOut = false;
  try {
    response = await sendWithRetry(plan);
  } catch (failure) {
    if (failure && failure.response) { response = failure.response; }   // still 502/503/504 after the retries: handled like any other answer below
    else {
      const networkError = failure && failure.cause ? failure.cause : failure;
      timedOut = !!(failure && failure.timeout);
      if (!isApi || !token) throw networkError;
      // ---- no connection (or no answer in time) ----
      if (method === "GET") {
        if (saved) return json(saved.data, 200, { "X-FlexFit-Offline": "1", "X-FlexFit-Saved-At": String(saved.at) });
        return json({ success: false, message: "You're offline and this hasn't been opened before, so there is nothing saved to show yet." }, 503, { "X-FlexFit-Offline": "1" });
      }
      if (isQueueable(method, url) && (await enqueue({ method, url, body: init.body, meta: options.meta }))) {
        window.dispatchEvent(new CustomEvent("mydailyos:toast", { detail: { message: timedOut ? "The server is slow — saved on this device and will sync automatically." : "You're offline — saved on this device and will sync automatically.", type: "info", duration: 4000 } }));
        try { window.dispatchEvent(new CustomEvent("flexfit:api-write", { detail: { method, url } })); } catch { /* ignore */ }
        return json({ success: true, queued: true, offline: true }, 202, { "X-FlexFit-Offline": "1" });
      }
      return json({ success: false, message: timedOut ? "The server took too long to answer. Please try again." : "You're offline. This change needs a connection — please try again when you're back online." }, 503, { "X-FlexFit-Offline": "1" });
    }
  }
  if (isApi && !isWakingFailure({ status: response.status })) serverWake.markUp(); // any real answer proves the server is awake: the banner hides now
  // A saved copy was shown instead of waiting: a waking-server answer (502/503/504) with a saved copy falls back to it too.
  if (saved && method === "GET" && isWakingFailure({ status: response.status })) return json(saved.data, 200, { "X-FlexFit-Offline": "1", "X-FlexFit-Saved-At": String(saved.at) });

  if (response.status === 401 && token) {
    clearSession();
    window.dispatchEvent(new Event("mydailyos:unauthorized"));
  }
  if (isApi && method === "GET" && response.ok) {
    response.clone().json().then((data) => saveGet(url, data)).catch(() => {});
  }
  // The tour learns about real actions (a logged glass of water, a planned day) from this one event; nothing leaves the browser.
  if (isApi && method !== "GET" && response.ok) {
    if (token && countsAsChange(method, url)) changeWatch.noteOwnWrite();
    try { window.dispatchEvent(new CustomEvent("flexfit:api-write", { detail: { method, url } })); } catch { /* ignore */ }
  }
  return response;
}

/** Every request goes through here, so the screen can always show "Saving..." / "Loading..." (components/NetworkActivity.jsx). */
export async function apiFetch(input, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const id = beginRequest({ write: method !== "GET" });
  try { return await apiFetchInner(input, options); } finally { endRequest(id); }
}

/** Sends one queued change (used by the replay loop). Returns { ok, status }. */
async function sendQueued(op) {
  const token = getToken(); const extras = requestExtras();
  const res = await fetch(op.url, { method: op.method, headers: { "Content-Type": "application/json", Accept: "application/json", ...(extras.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(extras.credentials ? { credentials: extras.credentials } : {}), ...(op.body !== undefined ? { body: op.body } : {}) });
  let data = null, message = "";
  if (res.ok && token && countsAsChange(op.method, op.url)) changeWatch.noteOwnWrite();
  try { const j = await res.clone().json(); if (res.ok) data = j; else message = j && j.message ? String(j.message) : ""; } catch { /* no body */ }
  return { ok: res.ok, status: res.status, data, message };
}

export const syncNow = () => flushQueue(sendQueued);

/** Call once at startup: replay on reconnect, on tab focus, on a timer while changes wait. */
let syncStarted = false;
const CHANGE_CHECK_EVERY_MS = 30000;   // while the tab is open and visible
const MISSED_RETRY_GAP_MS = 60000;
let versionUnsupportedUntil = 0;

/** One cheap call: has the PHONE (or a widget) changed something since we last looked? If so the page reloads (ff:refresh). */
async function checkRemoteChange() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  if (!navigator.onLine || serverWake.getState().phase !== "up" || Date.now() < versionUnsupportedUntil || !isSignedIn()) return;
  try {
    const { url, init } = buildRequest("/api/sync/version", { cache: "no-store" });
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
    let res; try { res = await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
    if (res.status === 404) { versionUnsupportedUntil = Date.now() + 30 * 60000; return; } // an older server: ask again later
    if (!res.ok) return;
    const j = await res.json();
    if (changeWatch.check(j && j.v) === "changed") fireRefresh();
  } catch { /* offline or slow: the next round asks again */ }
}

// Reads that fell back to a saved copy without a fresh answer: once the server answers, reload them (at most once a minute).
function retryMissed() {
  if (!missedFresh || !navigator.onLine || serverWake.getState().phase !== "up" || Date.now() - lastRefreshAt < MISSED_RETRY_GAP_MS) return;
  missedFresh = false; fireRefresh();
}

let watchStarted = false;
function startChangeWatch() {
  if (watchStarted) return;
  watchStarted = true;
  let prevPhase = serverWake.getState().phase;
  serverWake.subscribe(() => {
    const ph = serverWake.getState().phase;
    if (ph === "up" && prevPhase !== "up") { retryMissed(); checkRemoteChange(); }
    prevPhase = ph;
  });
  window.addEventListener("online", () => { retryMissed(); });
  window.setInterval(() => { checkRemoteChange(); retryMissed(); }, CHANGE_CHECK_EVERY_MS);
  checkRemoteChange();
}

export function startOfflineSync() {
  if (syncStarted) return;
  syncStarted = true;
  startChangeWatch();
  refreshPending();
  const go = () => { if (navigator.onLine) syncNow(); };
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") go(); });
  window.setInterval(go, 30000);
  go();
}
