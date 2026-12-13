import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { countsAsChange, createChangeWatch, READ_ONLY_POSTS } from "./syncVersion.js";
import { raceSaved } from "./savedRace.js";

test("change watch: our own writes are not 'changed', someone else's are, a restart is", () => {
  const w = createChangeWatch();
  assert.equal(w.check("b1.5"), "first");
  assert.equal(w.check("b1.5"), "same");
  w.noteOwnWrite(); w.noteOwnWrite();
  assert.equal(w.check("b1.7"), "same");
  assert.equal(w.check("b1.8"), "changed");
  w.noteOwnWrite();
  assert.equal(w.check("b1.10"), "changed");
  assert.equal(w.check("b2.0"), "changed");
  assert.equal(w.check("b2.0"), "same");
});

test("change watch: a write the server had not counted yet is trusted for one more check only; garbage changes nothing", () => {
  const w = createChangeWatch();
  w.check("b1.3"); w.noteOwnWrite();
  assert.equal(w.check("b1.3"), "same");
  assert.equal(w.check("b1.4"), "same");
  assert.equal(w.check("b1.5"), "changed");
  assert.equal(w.check(undefined), "unknown");
  assert.equal(w.check("b1.5"), "same");
  w.reset();
  assert.equal(w.check("b1.9"), "first");
});

test("which requests the server counts (full URLs and query strings too)", () => {
  assert.equal(countsAsChange("POST", "https://api.example.com/api/water"), true);
  assert.equal(countsAsChange("DELETE", "/api/food-logs/1"), true);
  assert.equal(countsAsChange("GET", "/api/water"), false);
  assert.equal(countsAsChange("POST", "/api/telemetry"), false);
  assert.equal(countsAsChange("POST", "https://x.test/api/coach/next-step?a=1"), false);
  for (const p of READ_ONLY_POSTS) assert.equal(countsAsChange("POST", p), false);
});

test("the read-only list is the same as the server's and the phone's", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const find = (rel) => { const p = path.resolve(here, rel); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null; };
  const grab = (src, from) => { const i = src.indexOf(from); return [...src.slice(i, src.indexOf("];", i)).matchAll(/["']([^"']+)["']/g)].map((m) => m[1]).filter((x) => x.startsWith("/api/")).sort(); };
  const want = [...READ_ONLY_POSTS].sort();
  const server = find("../../../server/lib/userCache.js");
  if (server) assert.deepEqual(grab(server, "const READ_ONLY_POSTS"), want);
  const phone = find("../../../../flexfit-mobile/src/utils/syncVersion.ts");
  if (phone) assert.deepEqual(grab(phone, "export const READ_ONLY_POSTS"), want);
});

const manual = () => { let fire = null, cancelled = false; return { timer: (fn) => { fire = fn; return { cancel: () => { cancelled = true; } }; }, fire: () => fire(), cancelled: () => cancelled }; };
const tick = () => new Promise((r) => setImmediate(r));
const deferred = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };

test("saved copy race: quick answer wins; too slow shows the copy and still uses the late answer", async () => {
  const t1 = manual();
  assert.deepEqual(await raceSaved({ fetch: async () => ({ v: 2 }), saved: { v: 1 }, waitMs: 6000, canUseSaved: () => true, timer: t1.timer }), { data: { v: 2 }, stale: false });
  assert.equal(t1.cancelled(), true);
  const t2 = manual(), d = deferred(); const late = []; 
  const p = raceSaved({ fetch: () => d.p, saved: { v: 1 }, waitMs: 6000, canUseSaved: () => true, onLate: (v) => late.push(v), timer: t2.timer });
  t2.fire();
  assert.deepEqual(await p, { data: { v: 1 }, stale: true });
  d.resolve({ v: 2 }); await tick();
  assert.deepEqual(late, [{ v: 2 }]);
});

test("saved copy race: an equal late answer changes nothing; a late failure is 'missed', never thrown; refusals are thrown", async () => {
  const t = manual(), d = deferred(); const late = []; 
  const p = raceSaved({ fetch: () => d.p, saved: { v: 1 }, waitMs: 6000, canUseSaved: () => true, onLate: (v) => late.push(v), timer: t.timer });
  t.fire(); await p; d.resolve({ v: 1 }); await tick();
  assert.equal(late.length, 0);
  const t2 = manual(), d2 = deferred(); let missed = 0;
  const p2 = raceSaved({ fetch: () => d2.p, saved: 1, waitMs: 6000, canUseSaved: () => true, onMissed: () => missed++, timer: t2.timer });
  t2.fire(); await p2; d2.reject({ network: true }); await tick();
  assert.equal(missed, 1);
  await assert.rejects(raceSaved({ fetch: async () => { throw { status: 404 }; }, saved: 1, waitMs: 6000, canUseSaved: (e) => !!e.network, timer: manual().timer }));
});

import { backoffFor, isTemporaryStatus } from "./retryBackoff.js";
test("retry waits grow then stay at 5 minutes; only temporary failures are retried", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(backoffFor), [15000, 30000, 60000, 120000, 300000, 300000]);
  assert.equal(backoffFor(0), 15000);
  for (const s of [0, undefined, 408, 429, 502, 503, 504]) assert.equal(isTemporaryStatus(s), true, String(s));
  for (const s of [400, 401, 404, 409, 422]) assert.equal(isTemporaryStatus(s), false, String(s));
});
