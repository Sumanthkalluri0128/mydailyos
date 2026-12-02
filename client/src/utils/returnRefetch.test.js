import test from "node:test";
import assert from "node:assert/strict";
import { makeThrottle, startReturnRefetch } from "./returnRefetch.js";

const fakeTarget = () => { const h = {}; return { visibilityState: "visible", addEventListener: (n, f) => { (h[n] = h[n] || new Set()).add(f); }, removeEventListener: (n, f) => h[n]?.delete(f), emit: (n) => (h[n] ? [...h[n]].forEach((f) => f()) : null), count: (n) => (h[n] ? h[n].size : 0) }; };

test("throttle: first call runs, calls inside the gap do not, after the gap they do, force always does", () => {
  let t = 1000; const ok = makeThrottle(20000, () => t);
  assert.equal(ok(), true); t += 5000; assert.equal(ok(), false); t += 16000; assert.equal(ok(), true); t += 1; assert.equal(ok(), false); assert.equal(ok(true), true);
});

test("coming back to the tab refetches at most once per 20 s; hidden does nothing; online refetches even inside the gap", () => {
  const doc = fakeTarget(), win = fakeTarget(); let t = 0; const fired = [];
  const stop = startReturnRefetch({ doc, win, fire: (why) => fired.push(why), now: () => t });
  doc.visibilityState = "hidden"; doc.emit("visibilitychange"); assert.deepEqual(fired, []);
  doc.visibilityState = "visible"; doc.emit("visibilitychange"); assert.deepEqual(fired, ["visible"]);
  t = 10000; doc.emit("visibilitychange"); assert.deepEqual(fired, ["visible"], "inside 20 s");
  t = 12000; win.emit("online"); assert.deepEqual(fired, ["visible", "online"]);
  t = 40000; doc.emit("visibilitychange"); assert.equal(fired.length, 3);
  stop(); assert.equal(doc.count("visibilitychange"), 0); assert.equal(win.count("online"), 0);
});

test("the default action is the existing ff:refresh event, and App.jsx starts it", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("./returnRefetch.js", import.meta.url), "utf8"), /ff:refresh/);
  assert.match(readFileSync(new URL("../App.jsx", import.meta.url), "utf8"), /startReturnRefetch\(\)/);
});
