// The Gym log takes its goal weight from the profile, not from its own saved goal.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "./gymMath.js";

test("the profile goal weight replaces one saved in an older gym goal", () => {
  const old = { startDate: "2026-01-01", weightKg: 80, bodyFat: 15, sites: {} };
  assert.deepEqual(G.withSharedWeight(old, 72), { ...old, weightKg: 72 });
  assert.equal(G.withSharedWeight(old, null).weightKg, undefined);
  assert.equal(G.withSharedWeight(null, 72).weightKg, 72);
  assert.equal(G.withSharedWeight(null, null), null);
});
