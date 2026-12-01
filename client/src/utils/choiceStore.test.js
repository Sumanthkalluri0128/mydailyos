import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.sessionStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
const { readChoice, writeChoice } = await import("./choiceStore.js");

test("a written choice is read back; an unknown or stale one falls back", () => {
  assert.equal(readChoice("t", ["a", "b"], "a"), "a");
  writeChoice("t", "b");
  assert.equal(readChoice("t", ["a", "b"], "a"), "b");
  writeChoice("t", "gone");
  assert.equal(readChoice("t", ["a", "b"], "a"), "a");
});
test("without storage it just returns the fallback", () => {
  const keep = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readChoice("x", null, "z"), "z");
  assert.doesNotThrow(() => writeChoice("x", "y"));
  globalThis.sessionStorage = keep;
});
