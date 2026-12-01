import test from "node:test";
import assert from "node:assert/strict";
import { SCROLL_VERSION, SCROLL_TTL_MS, parseScroll, recordScroll, savedScrollFor, planRestore } from "./scrollMemory.js";

const NOW = 1_700_000_000_000;

test("a saved position comes back for the same page only", () => {
  const raw = recordScroll({}, "food", 1234.4, NOW);
  assert.equal(savedScrollFor(raw, "food", NOW + 1000), 1234);
  assert.equal(savedScrollFor(raw, "weight", NOW + 1000), 0);
});
test("near the top is not remembered, and clears an older position", () => {
  const a = recordScroll({}, "food", 900, NOW);
  const b = recordScroll(parseScroll(a, NOW), "food", 5, NOW + 10);
  assert.equal(savedScrollFor(b, "food", NOW + 20), 0);
});
test("old, future-dated, wrong-version and broken data are ignored", () => {
  const raw = recordScroll({}, "food", 900, NOW);
  assert.equal(savedScrollFor(raw, "food", NOW + SCROLL_TTL_MS + 1), 0);
  assert.equal(savedScrollFor(raw, "food", NOW - 3_600_000), 0);
  assert.deepEqual(parseScroll(JSON.stringify({ v: SCROLL_VERSION + 1, pages: { food: { y: 9, at: NOW } } }), NOW), {});
  for (const bad of [null, "", "{", "[]", JSON.stringify({ v: SCROLL_VERSION, pages: { a: { y: "x", at: NOW } } })]) assert.deepEqual(parseScroll(bad, NOW), {});
});
test("only the 25 newest pages are kept", () => {
  let map = {};
  for (let i = 0; i < 30; i++) map = parseScroll(recordScroll(map, `p${i}`, 500 + i, NOW + i), NOW + 100);
  assert.equal(Object.keys(map).length, 25);
  assert.ok(map.p29 && !map.p0);
});
test("restore waits while the page is too short, then applies", () => {
  const base = { target: 2000, viewHeight: 800 };
  assert.equal(planRestore({ ...base, docHeight: 900, elapsedMs: 100 }).action, "wait");
  assert.deepEqual(planRestore({ ...base, docHeight: 2800, elapsedMs: 100 }), { action: "apply", y: 2000 });
});
test("if the page never gets tall enough it goes to the nearest valid spot after the limit", () => {
  assert.deepEqual(planRestore({ target: 5000, docHeight: 1800, viewHeight: 800, elapsedMs: 2500 }), { action: "clamp", y: 1000 });
  assert.deepEqual(planRestore({ target: 5000, docHeight: 600, viewHeight: 800, elapsedMs: 3000 }), { action: "clamp", y: 0 });
});
