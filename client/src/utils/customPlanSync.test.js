import test from "node:test";
import assert from "node:assert/strict";
import { agreed, emptySync, plansKey, reconcile } from "./customPlanSync.js";

const P = (id, name = id) => ({ id, name, createdAt: 1, days: [] });
const remote = (over = {}) => ({ plans: [], removed: [], source: "auto", plansAt: 10, sourceAt: 0, ...over });

test("first time on a device: plans already on the server are adopted, nothing is sent", () => {
  const r = reconcile({ plans: [], source: "auto", sync: emptySync() }, remote({ plans: [P("a")], source: "custom:a", sourceAt: 5 }));
  assert.deepEqual(r.plans.map((p) => p.id), ["a"]); assert.equal(r.source, "custom:a"); assert.equal(r.pushPlans, false); assert.equal(r.pushSource, false);
});
test("first time with plans made here and an empty server: they are sent, and the plan in use too", () => {
  const r = reconcile({ plans: [P("a")], source: "custom:a", sync: emptySync() }, remote());
  assert.equal(r.pushPlans, true); assert.equal(r.pushSource, true); assert.equal(r.source, "custom:a");
});
test("plans on both sides: joined, nothing lost, and the server gets the joined list", () => {
  const r = reconcile({ plans: [P("mine")], source: "auto", sync: emptySync() }, remote({ plans: [P("theirs")] }));
  assert.deepEqual(r.plans.map((p) => p.id).sort(), ["mine", "theirs"]); assert.equal(r.pushPlans, true);
});
test("nothing edited here: whatever the server has now (even a plan deleted on the other device) is taken", () => {
  const sync = agreed([P("a"), P("b")], "auto", { plansAt: 1 });
  const r = reconcile({ plans: [P("a"), P("b")], source: "auto", sync }, remote({ plans: [P("a")], removed: ["b"] }));
  assert.deepEqual(r.plans.map((p) => p.id), ["a"]); assert.equal(r.pushPlans, false);
});
test("edited here: the edit wins and is sent; a plan deleted elsewhere does not come back", () => {
  const sync = agreed([P("a"), P("b")], "auto", { plansAt: 1 });
  const r = reconcile({ plans: [P("a", "Renamed"), P("b")], source: "auto", sync }, remote({ plans: [P("a")], removed: ["b"] }));
  assert.deepEqual(r.plans.map((p) => p.id), ["a"]); assert.equal(r.plans[0].name, "Renamed"); assert.equal(r.pushPlans, true);
});
test("the phone switched plan: the web follows. Switched here: the web wins and sends it", () => {
  const sync = agreed([P("a")], "custom:a", { sourceAt: 5 });
  assert.equal(reconcile({ plans: [P("a")], source: "custom:a", sync }, remote({ plans: [P("a")], source: "classic", sourceAt: 9 })).source, "classic");
  const r = reconcile({ plans: [P("a")], source: "auto", sync }, remote({ plans: [P("a")], source: "classic", sourceAt: 9 }));
  assert.equal(r.source, "auto"); assert.equal(r.pushSource, true);
});
test("a plan in use that no longer exists falls back to automatic", () => {
  const sync = agreed([], "auto", {});
  const r = reconcile({ plans: [], source: "auto", sync }, remote({ plans: [], source: "custom:gone", sourceAt: 3 }));
  assert.equal(r.source, "auto");
});
test("offline-style round (server not asked): only what changed here is sent", () => {
  const sync = agreed([P("a")], "auto", {});
  assert.deepEqual(reconcile({ plans: [P("a")], source: "auto", sync }, null), { plans: [P("a")], source: "auto", pushPlans: false, pushSource: false });
  const r = reconcile({ plans: [P("a"), P("b")], source: "custom:b", sync }, null);
  assert.equal(r.pushPlans, true); assert.equal(r.pushSource, true);
});
test("plansKey is stable for the same list", () => { assert.equal(plansKey([P("a")]), plansKey([P("a")])); assert.equal(plansKey(null), "[]"); });
