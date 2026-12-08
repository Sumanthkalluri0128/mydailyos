import test from "node:test";
import assert from "node:assert/strict";

// A tiny browser: localStorage, window, navigator. (No indexedDB, so the store falls back to localStorage, as in private mode.)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), get length() { return mem.size; }, key: (i) => [...mem.keys()][i] ?? null };
globalThis.window = { location: { origin: "http://app.test" }, addEventListener() {}, dispatchEvent() {} };
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
const signIn = (email) => localStorage.setItem("mydailyos_user", JSON.stringify({ email }));

const api = await import("./offlineApi.js");
const reset = async () => { mem.clear(); await api.wipeAll(); };

test("only safe creates are queueable (POST to known paths)", () => {
  assert.equal(api.isQueueable("POST", "http://api/api/water"), true);
  assert.equal(api.isQueueable("post", "/api/food-logs"), true);
  assert.equal(api.isQueueable("POST", "/api/meal-plans/abc/log"), true);
  assert.equal(api.isQueueable("GET", "/api/water"), false);
  assert.equal(api.isQueueable("DELETE", "/api/water"), false);
  assert.equal(api.isQueueable("POST", "/api/account/delete"), false);
});

test("saved GET copy: kept per person, never shown to another", async () => {
  await reset(); signIn("a@x.com");
  await api.saveGet("/api/water?date=1", { total: 500 });
  assert.deepEqual((await api.savedGet("/api/water?date=1")).data, { total: 500 });
  signIn("b@x.com"); assert.equal(await api.savedGet("/api/water?date=1"), null);
  localStorage.removeItem("mydailyos_user"); assert.equal(await api.savedGet("/api/water?date=1"), null);
});

test("offline write: queued with a client id, nothing queued with nobody signed in", async () => {
  await reset(); localStorage.removeItem("mydailyos_user");
  assert.equal(await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: 250 }) }), false);
  signIn("a@x.com");
  assert.equal(await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: 250 }) }), true);
  const ops = await api.pendingOps();
  assert.equal(ops.length, 1); assert.ok(JSON.parse(ops[0].body).clientId, "a retry can never create a duplicate");
  assert.equal(api.getOfflineState().pending, 1);
});

test("flush: sends oldest first, empties the queue, reports what was sent", async () => {
  await reset(); signIn("a@x.com");
  for (const ml of [100, 200, 300]) await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: ml }) });
  const seen = [];
  const r = await api.flushQueue(async (op) => { seen.push(JSON.parse(op.body).amountMl); return { ok: true, status: 201 }; });
  assert.deepEqual(seen, [100, 200, 300]); assert.deepEqual(r, { sent: 3, dropped: 0 });
  assert.equal((await api.pendingOps()).length, 0); assert.equal(api.getOfflineState().pending, 0);
});

test("flush: a server error or lost connection stops and keeps the rest; a refusal drops only that change", async () => {
  await reset(); signIn("a@x.com");
  const add = (ml) => api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: ml }) });
  const events = []; api.setTelemetry((e) => events.push(e));
  await add(1); await add(2); await add(3);
  let r = await api.flushQueue(async (op) => (JSON.parse(op.body).amountMl === 2 ? { ok: false, status: 503 } : { ok: true, status: 200 }));
  assert.deepEqual(r, { sent: 1, dropped: 0 }); assert.equal((await api.pendingOps()).length, 2);
  assert.deepEqual(events, [{ syncFailed: 1 }]);
  r = await api.flushQueue(async (op) => (JSON.parse(op.body).amountMl === 2 ? { ok: false, status: 400 } : { ok: true, status: 200 }));
  assert.deepEqual(r, { sent: 1, dropped: 1 }); assert.equal((await api.pendingOps()).length, 0);
  assert.match(api.getOfflineState().lastError, /1 offline change could not be saved/);
  assert.deepEqual(events[1], { writesDropped: 1 });
  await add(9); r = await api.flushQueue(async () => { throw new Error("network"); });
  assert.equal(r.sent, 0); assert.equal((await api.pendingOps()).length, 1, "still waiting");
  api.setTelemetry(null);
});

test("flush: 401 and 429 keep everything (sign-in expired / slow down); nothing is sent while offline", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/weight", body: JSON.stringify({ weightKg: 70 }) });
  for (const status of [401, 429]) { const r = await api.flushQueue(async () => ({ ok: false, status })); assert.deepEqual(r, { sent: 0, dropped: 0 }); }
  assert.equal((await api.pendingOps()).length, 1);
  navigator.onLine = false; let called = false;
  await api.flushQueue(async () => { called = true; return { ok: true }; }); assert.equal(called, false);
  navigator.onLine = true;
});

test("another person's waiting changes are never sent by this person, and are purged on sign-in", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: 111 }) });
  await api.saveGet("/api/water", { x: 1 });
  signIn("b@x.com"); const sent = [];
  await api.flushQueue(async (op) => { sent.push(op); return { ok: true, status: 200 }; }); assert.equal(sent.length, 0);
  await api.purgeOthers();
  assert.equal(await api.savedGet("/api/water"), null);
  signIn("a@x.com"); assert.equal((await api.pendingOps()).length, 0, "a's queue was purged for b's session");
});

test("queued changes older than a week are dropped, not replayed blindly", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: 5 }) });
  const key = [...mem.keys()].find((k) => k.endsWith("queue"));
  const q = JSON.parse(mem.get(key)); q[0].at = Date.now() - 8 * 24 * 3600 * 1000; mem.set(key, JSON.stringify(q));
  const sent = []; await api.flushQueue(async (op) => { sent.push(op); return { ok: true, status: 200 }; });
  assert.equal(sent.length, 0); assert.equal((await api.pendingOps()).length, 0);
});

test("coach check-in and Apply taps are queued offline; undo, offers and the cycle log are not", async () => {
  const { isQueueable } = await import("./offlineApi.js");
  assert.equal(isQueueable("POST", "/api/coach/readiness"), true);
  assert.equal(isQueueable("POST", "/api/coach/weekly/apply"), true);
  assert.equal(isQueueable("POST", "/api/coach/weekly/undo"), false);
  assert.equal(isQueueable("POST", "/api/coach/offer/apply"), false);
  assert.equal(isQueueable("GET", "/api/coach/readiness"), false);
});

test("dropQueued: cancels only the matching waiting creates of the signed-in person", async () => {
  await reset(); signIn("a@x.com");
  const add = (url, clientId, extra = {}) => api.enqueue({ method: "POST", url, body: JSON.stringify({ clientId, ...extra }) });
  await add("/api/body-plan/session", "wp-ws-1");
  await add("/api/activities/logs", "wp-ws-2");
  await add("/api/water", "w-keep", { amountMl: 250 });
  signIn("b@x.com"); await add("/api/body-plan/session", "wp-ws-1");   // someone else's change with the same id must survive
  signIn("a@x.com");
  const gone = new Set(["wp-ws-1"]);
  const removed = await api.dropQueued((op) => { try { return gone.has(JSON.parse(op.body).clientId); } catch { return false; } });
  assert.equal(removed, 1);
  const mine = await api.pendingOps();
  assert.deepEqual(mine.map((o) => JSON.parse(o.body).clientId).sort(), ["w-keep", "wp-ws-2"]);
  assert.equal(api.getOfflineState().pending, 2);
  signIn("b@x.com");
  assert.equal((await api.pendingOps()).length, 1, "the other person's queued change is still waiting");
});

test("dropQueued: nothing matches, nobody signed in, or an empty queue: a quiet zero", async () => {
  await reset(); signIn("a@x.com");
  assert.equal(await api.dropQueued(() => true), 0, "empty queue");
  await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ amountMl: 1 }) });
  assert.equal(await api.dropQueued(() => false), 0);
  assert.equal((await api.pendingOps()).length, 1);
  localStorage.removeItem("mydailyos_user");
  assert.equal(await api.dropQueued(() => true), 0, "nobody signed in: nothing is removed");
});

test("dropQueued: waits for a replay in progress, and a replay that starts while it works sends nothing", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ clientId: "c1", amountMl: 1 }) });
  let release; const gate = new Promise((r) => { release = r; });
  const sentIds = [];
  const flush = api.flushQueue(async (op) => { await gate; sentIds.push(JSON.parse(op.body).clientId); return { ok: true, status: 201 }; });
  let dropped = false;
  const drop = api.dropQueued(() => true).then((n) => { dropped = true; return n; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(dropped, false, "waits while the replay is running");
  release(); await flush; await drop;
  assert.deepEqual(sentIds, ["c1"], "the replay finished its own work first");
  // now the reverse: a replay asked for while dropQueued is working must not send what is about to be cancelled
  await api.enqueue({ method: "POST", url: "/api/water", body: JSON.stringify({ clientId: "c2", amountMl: 1 }) });
  const sent2 = [];
  const d2 = api.dropQueued((op) => JSON.parse(op.body).clientId === "c2");
  const f2 = await api.flushQueue(async (op) => { sent2.push(op); return { ok: true, status: 201 }; });
  assert.equal(await d2, 1);
  assert.deepEqual(f2, { sent: 0, dropped: 0 });
  assert.deepEqual(sent2, [], "the cancelled create was never sent");
  assert.equal((await api.pendingOps()).length, 0);
});

// ---------------------------------------------------------------- v84: edits and deletes
test("edits and deletes of the same things are queueable; unrelated or unsafe ones are not", () => {
  const q = api.isQueueable;
  for (const [m, u] of [["PATCH", "/api/food-logs/abc"], ["PUT", "/api/food-logs/abc"], ["DELETE", "/api/food-logs/abc"], ["DELETE", "/api/water/abc"], ["PATCH", "/api/weight/abc"], ["DELETE", "/api/weight/abc"],
    ["PATCH", "/api/tasks/abc"], ["PATCH", "/api/tasks/abc/toggle"], ["DELETE", "/api/tasks/abc"], ["PATCH", "/api/activities/logs/abc"], ["DELETE", "/api/activities/logs/abc"], ["PATCH", "/api/meal-plans/abc"], ["DELETE", "/api/meal-plans/abc"], ["DELETE", "http://api.test/api/water/local:w-1"]]) assert.equal(q(m, u), true, `${m} ${u}`);
  for (const [m, u] of [["DELETE", "/api/weight/scales/abc"], ["PATCH", "/api/weight/scales/abc"], ["DELETE", "/api/meal-plans/templates"], ["POST", "/api/meal-plans/clear"], ["DELETE", "/api/activities/logs"], ["DELETE", "/api/account"], ["DELETE", "/api/food-logs"], ["GET", "/api/food-logs/abc"], ["PATCH", "/api/profile"]]) assert.equal(q(m, u), false, `${m} ${u}`);
});

test("queued edits and deletes keep their order and carry no invented body or client id", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "PATCH", url: "/api/food-logs/f1", body: JSON.stringify({ calories: 300 }) });
  await api.enqueue({ method: "DELETE", url: "/api/water/w1" });
  await api.enqueue({ method: "PATCH", url: "/api/food-logs/f1", body: JSON.stringify({ calories: 350 }) });
  const seen = []; await api.flushQueue(async (op) => { seen.push([op.method, op.url, op.body]); return { ok: true, status: 200 }; });
  assert.deepEqual(seen, [["PATCH", "/api/food-logs/f1", '{"calories":300}'], ["DELETE", "/api/water/w1", undefined], ["PATCH", "/api/food-logs/f1", '{"calories":350}']]);
});

test("an edit of something created offline is folded into its waiting create; a delete cancels the create", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/food-logs", body: JSON.stringify({ clientId: "c-1", name: "Rice", calories: 200 }) });
  await api.enqueue({ method: "PATCH", url: "/api/food-logs/local:c-1", body: JSON.stringify({ calories: 260 }) });
  let ops = await api.pendingOps();
  assert.equal(ops.length, 1); assert.deepEqual(JSON.parse(ops[0].body), { clientId: "c-1", name: "Rice", calories: 260 });
  await api.enqueue({ method: "DELETE", url: "/api/food-logs/local:c-1" });
  assert.equal((await api.pendingOps()).length, 0, "the create never reached the server, so nothing is sent at all");
});

test("an edit of an item created offline reaches the REAL id once the create was accepted", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/tasks", body: JSON.stringify({ clientId: "t-9", title: "Call" }) });
  await api.enqueue({ method: "PATCH", url: "/api/tasks/local:t-9/toggle", body: JSON.stringify({ completed: true }) });
  const seen = [];
  const r = await api.flushQueue(async (op) => { seen.push([op.method, op.url]); return op.method === "POST" ? { ok: true, status: 201, data: { success: true, task: { _id: "srv123" } } } : { ok: true, status: 200 }; });
  assert.deepEqual(seen, [["POST", "/api/tasks"], ["PATCH", "/api/tasks/srv123/toggle"]]); assert.deepEqual(r, { sent: 2, dropped: 0 });
});

test("an edit whose create is gone is reported, not sent with a made-up id", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "PATCH", url: "/api/tasks/local:never/toggle", body: JSON.stringify({ completed: true }) });
  let called = false; const r = await api.flushQueue(async () => { called = true; return { ok: true, status: 200 }; });
  assert.equal(called, false); assert.equal(r.dropped, 1);
  const d = await api.getDropped(); assert.equal(d.length, 1); assert.match(d[0].why, /never saved/);
});

test("changes the server refuses for good are listed for the person (not silently discarded); 5xx / 401 / 429 still retry; a delete of something already gone is fine", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "PATCH", url: "/api/food-logs/gone", body: JSON.stringify({ calories: 1 }), meta: { label: "Edit: Rice" } });
  await api.enqueue({ method: "DELETE", url: "/api/water/already" });
  const r = await api.flushQueue(async (op) => (op.method === "DELETE" ? { ok: false, status: 404 } : { ok: false, status: 404, message: "Entry not found" }));
  assert.deepEqual(r, { sent: 1, dropped: 1 });
  const d = await api.getDropped(); assert.equal(d.length, 1); assert.equal(d[0].label, "Edit: Rice"); assert.equal(d[0].why, "Entry not found");
  assert.equal(api.getOfflineState().dropped, 1);
  await api.enqueue({ method: "DELETE", url: "/api/water/x" });
  for (const status of [401, 429, 503]) { const rr = await api.flushQueue(async () => ({ ok: false, status })); assert.equal(rr.dropped, 0); }
  assert.equal((await api.pendingOps()).length, 1);
  await api.clearDropped(); assert.equal((await api.getDropped()).length, 0); assert.equal(api.getOfflineState().dropped, 0);
});

test("a change that waited more than a week is reported in the list too", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "DELETE", url: "/api/water/old" });
  const key = [...mem.keys()].find((k) => k.endsWith("queue"));
  const q = JSON.parse(mem.get(key)); q[0].at = Date.now() - 9 * 24 * 3600 * 1000; mem.set(key, JSON.stringify(q));
  await api.flushQueue(async () => ({ ok: true, status: 200 }));
  const d = await api.getDropped(); assert.equal(d.length, 1); assert.match(d[0].why, /more than a week/);
  assert.match(api.getOfflineState().lastError, /waited more than a week/);
});

// ---- v88: the queue never loses a write made while a replay is on the network (review item 3)
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const body = (ml) => JSON.stringify({ amountMl: ml });

test("a change made WHILE a replay is waiting on the network is not erased when the replay finishes", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: body(250) });
  const hold = gate(); const sentBodies = [];
  const flush = api.flushQueue(async (op) => { sentBodies.push(JSON.parse(op.body).amountMl); await hold.p; return { ok: true, status: 201, data: {} }; });
  await new Promise((r) => setTimeout(r, 10));                       // the replay has read its snapshot and is now "on the network"
  assert.equal(await api.enqueue({ method: "POST", url: "/api/water", body: body(500) }), true);   // the person logs 500 ml right now
  hold.open(); const r = await flush;
  assert.equal(r.sent, 1);
  const left = await api.pendingOps();
  assert.equal(left.length, 1, "the 500 ml entry must still be waiting");
  assert.equal(JSON.parse(left[0].body).amountMl, 500);
  // and the next replay sends it
  const again = await api.flushQueue(async (op) => { sentBodies.push(JSON.parse(op.body).amountMl); return { ok: true, status: 201, data: {} }; });
  assert.equal(again.sent, 1); assert.deepEqual(sentBodies, [250, 500]); assert.equal((await api.pendingOps()).length, 0);
});

test("a failed replay keeps what it could not send AND what was added meanwhile, in order", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: body(100) });
  await api.enqueue({ method: "POST", url: "/api/water", body: body(200) });
  const hold = gate();
  const flush = api.flushQueue(async (op) => { await hold.p; return JSON.parse(op.body).amountMl === 100 ? { ok: true, status: 201, data: {} } : { ok: false, status: 503 }; });
  await new Promise((r) => setTimeout(r, 10));
  await api.enqueue({ method: "POST", url: "/api/water", body: body(300) });
  hold.open(); await flush;
  assert.deepEqual((await api.pendingOps()).map((o) => JSON.parse(o.body).amountMl), [200, 300]);
});

test("an edit made while its create is being sent is not lost: it follows the accepted create as an edit of the real id", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/food-logs", body: JSON.stringify({ foodName: "Rice", clientId: "c-1", consumedQuantity: 1 }) });
  const hold = gate(); const seen = [];
  const flush = api.flushQueue(async (op) => { seen.push([op.method, op.url, JSON.parse(op.body || "{}").consumedQuantity]); await hold.p; return { ok: true, status: 201, data: { foodLog: { _id: "real-9" } } }; });
  await new Promise((r) => setTimeout(r, 10));
  await api.enqueue({ method: "PATCH", url: "/api/food-logs/local:c-1", body: JSON.stringify({ consumedQuantity: 3 }) });   // edited while the create is in flight
  hold.open(); await flush;
  const left = await api.pendingOps();
  assert.equal(left.length, 1, "the edit is still waiting");
  assert.equal(left[0].method, "PATCH"); assert.match(left[0].url, /local:c-1$/); assert.equal(JSON.parse(left[0].body).consumedQuantity, 3);
  const sent2 = [];
  await api.flushQueue(async (op) => { sent2.push([op.method, op.url]); return { ok: true, status: 200, data: {} }; });
  assert.deepEqual(sent2, [["PATCH", "/api/food-logs/real-9"]], "it reaches the REAL id");
});

test("many enqueues at once (two tabs, a double tap) all land: none overwrites another", async () => {
  await reset(); signIn("a@x.com");
  await Promise.all(Array.from({ length: 25 }, (_, i) => api.enqueue({ method: "POST", url: "/api/water", body: body(i + 1) })));
  assert.equal((await api.pendingOps()).length, 25);
});

test("dropQueued and enqueue racing leave a consistent queue", async () => {
  await reset(); signIn("a@x.com");
  await api.enqueue({ method: "POST", url: "/api/water", body: body(1) });
  await Promise.all([api.dropQueued((op) => JSON.parse(op.body).amountMl === 1), api.enqueue({ method: "POST", url: "/api/water", body: body(2) })]);
  assert.deepEqual((await api.pendingOps()).map((o) => JSON.parse(o.body).amountMl), [2]);
});

test("saved copies: searches are never kept, and the cache is trimmed to the newest ones instead of growing forever", async () => {
  await reset(); signIn("a@x.com");
  await api.saveGet("/api/foods/search?q=rice", { x: 1 });
  assert.equal(await api.savedGet("/api/foods/search?q=rice"), null, "a search is not saved");
  assert.equal(api.isSearchUrl("/api/foods?search=dal"), true); assert.equal(api.isSearchUrl("/api/water?date=2026-01-01"), false);
  for (let i = 0; i < 180; i += 1) await api.saveGet(`/api/water?date=d${i}`, { i });
  await api.pruneSavedCopies("a@x.com");
  const kept = [];
  for (let i = 0; i < 180; i += 1) if (await api.savedGet(`/api/water?date=d${i}`)) kept.push(i);
  assert.ok(kept.length <= 150 && kept.length >= 100, `kept ${kept.length}`);
  assert.ok(kept.includes(179), "the newest copy is kept");
});
