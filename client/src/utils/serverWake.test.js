// Web: timeout fallback to the saved copy, the retry cap, writes never retried, one shared /api/health ping (same rules as the phone app).
import test from "node:test";
import assert from "node:assert/strict";
import { runWithRetry, planFor, canUseSavedCopy, SAVED_TIMEOUT_MS, LONG_TIMEOUT_MS, GET_TOTAL_CAP_MS } from "./requestPolicy.js";
import { createServerWake } from "./serverWake.js";

const flush = () => new Promise((r) => setImmediate(r));
async function settle(n = 8) { for (let i = 0; i < n; i += 1) await flush(); }
function fakeTime(start = 1_000_000) {
  let t = start; let id = 0; const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { id += 1; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        t = Math.max(t, due[1].at); timers.delete(due[0]); due[1].fn(); await settle();
      }
      t = end; await settle();
    },
    sleep: async (ms) => { t += ms; },
    spend: (ms) => { t += ms; },
  };
}
const timeoutErr = { network: true, timeout: true, status: 0 };

test("with a saved copy: one try of ~6 s, and the failure is one the saved copy answers", async () => {
  const time = fakeTime(); const waited = [];
  assert.deepEqual(planFor("GET", true), { tries: 1, firstTimeoutMs: SAVED_TIMEOUT_MS });
  let err;
  try { await runWithRetry({ ...planFor("GET", true), now: time.now, sleep: time.sleep, once: async (ms) => { waited.push(ms); time.spend(ms); throw timeoutErr; } }); } catch (e) { err = e; }
  assert.deepEqual(waited, [6000]);
  assert.ok(canUseSavedCopy(err)); assert.ok(canUseSavedCopy({ status: 503 }));
  assert.ok(!canUseSavedCopy({ status: 500 })); assert.ok(!canUseSavedCopy({ status: 404 }));
});

test("without a saved copy a timeout is retried, inside the total cap", async () => {
  const time = fakeTime(); const start = time.now(); let tries = 0;
  assert.equal(planFor("GET", false).firstTimeoutMs, LONG_TIMEOUT_MS);
  await assert.rejects(() => runWithRetry({ ...planFor("GET", false), now: time.now, sleep: time.sleep, once: async (ms) => { tries += 1; time.spend(ms); throw timeoutErr; } }));
  assert.ok(time.now() - start <= GET_TOTAL_CAP_MS);
  assert.ok(tries >= 2 && tries <= 4);
});

test("502/503/504 are retried, 404 is not; a no-signal phone gives up after 3 quick tries", async () => {
  const time = fakeTime(); let n = 0;
  await runWithRetry({ ...planFor("GET", false), now: time.now, sleep: time.sleep, once: async () => { n += 1; if (n < 3) throw { status: 502 }; return "ok"; } });
  assert.equal(n, 3);
  let m = 0; await assert.rejects(() => runWithRetry({ ...planFor("GET", false), now: time.now, sleep: time.sleep, once: async () => { m += 1; throw { status: 404 }; } })); assert.equal(m, 1);
  let d = 0; const t0 = time.now();
  await assert.rejects(() => runWithRetry({ ...planFor("GET", false), now: time.now, sleep: time.sleep, once: async () => { d += 1; throw { network: true, timeout: false }; } }));
  assert.equal(d, 3); assert.ok(time.now() - t0 < 5000);
});

test("writes get exactly one attempt", async () => {
  for (const m of ["POST", "PATCH", "PUT", "DELETE"]) { assert.equal(planFor(m, false).tries, 1); assert.equal(planFor(m, true).tries, 1); }
  const time = fakeTime(); let n = 0;
  await assert.rejects(() => runWithRetry({ ...planFor("POST", false), now: time.now, sleep: time.sleep, once: async () => { n += 1; throw timeoutErr; } }));
  assert.equal(n, 1);
});

test("one shared health ping: overlapping callers send one, 20 s gap, force, and a real answer stops it and hides the banner", async () => {
  const time = fakeTime(); let pings = 0; let i = 0; const answers = [false, false, false, true];
  const wake = createServerWake({ ping: async () => { pings += 1; await flush(); return answers[Math.min(i++, 3)]; }, now: time.now, setTimer: time.setTimer, clearTimer: time.clearTimer, sleep: (ms) => new Promise((r) => time.setTimer(r, ms)) });
  wake.warmUp(); wake.warmUp(); wake.warmUp(true); wake.warmUp();
  await time.advance(1000);
  assert.equal(pings, 1); assert.equal(wake.getState().phase, "checking");
  await time.advance(2000); assert.equal(wake.getState().phase, "waking");
  const before = pings; wake.markUp();
  assert.equal(wake.getState().phase, "up");
  await time.advance(30000); assert.equal(pings, before);
  wake.warmUp(); await time.advance(100); assert.equal(pings, before + 1);   // 20 s passed: a new check is allowed
  console.log(`[web wake] 4 callers at once: 1 /api/health ping`);
});
