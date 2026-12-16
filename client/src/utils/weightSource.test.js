import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { saveWithWeighIn, splitProfileSave, changedFields } from "./profileSave.js";
import { isValidWeightKg } from "./weightRange.js";
import { parseCommand } from "./quickCommand.js";
import { setMainWeight, mainKgNow } from "./mainWeight.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const calls = () => {
  const seen = [];
  return { seen, postWeight: async (kg) => seen.push(["weigh", kg]), patchProfile: async (p) => seen.push(["patch", p]) };
};

test("onboarding with a typed weight creates a weigh-in, and the weight is not PATCHed", async () => {
  const c = calls();
  await saveWithWeighIn({ weightKg: 72.5, patch: { onboarded: true }, postWeight: c.postWeight, patchProfile: c.patchProfile });
  assert.deepEqual(c.seen, [["weigh", 72.5], ["patch", { onboarded: true }]]);
  const page = src("pages/OnboardingPage.jsx");
  assert.match(page, /saveWithWeighIn\(/);
  assert.match(page, /postWeight: postWeighIn/);
});

test("a failed weigh-in saves nothing else", async () => {
  const c = calls();
  await assert.rejects(saveWithWeighIn({ weightKg: 70, patch: { name: "A" }, postWeight: async () => { throw new Error("offline"); }, patchProfile: c.patchProfile }), /offline/);
  assert.deepEqual(c.seen, []);
});

test("a profile form sends only what changed, so a stale weight is never sent back", async () => {
  const loaded = { name: "A", currentWeightKg: 82, goals: { waterTargetMl: 3000, stepsTarget: 8000 } };
  const edited = { name: "B", currentWeightKg: 82, goals: { waterTargetMl: 3000, stepsTarget: 9000 } };
  assert.deepEqual(splitProfileSave(loaded, edited), { weightKg: null, patch: { name: "B", goals: { stepsTarget: 9000 } } });
  assert.deepEqual(changedFields(loaded, loaded), {});
  assert.match(src("pages/ProfilePage.jsx"), /splitProfileSave\(/);
});

test("450 kg is rejected everywhere on the web; 400 is accepted", async () => {
  assert.equal(isValidWeightKg(450), false);
  assert.equal(isValidWeightKg(400), true);
  assert.equal(parseCommand("weight 450"), null);
  assert.equal(parseCommand("weight 400").kg, 400);
  setMainWeight({ logs: [], profileKg: 450 });
  assert.ok(!mainKgNow());
  const c = calls();
  await assert.rejects(saveWithWeighIn({ weightKg: 450, patch: {}, ...c }));
  assert.deepEqual(c.seen, []);
});

test("no made-up body weight in the calorie screens, and the dead Account page is gone", () => {
  for (const f of ["pages/ExercisePage.jsx", "pages/WorkoutPlanPage.jsx", "utils/unifiedPlan.js", "utils/workoutStore.js", "components/workout/SessionView.jsx"]) {
    assert.doesNotMatch(src(f), /(\|\||\?\?|weightKg:)\s*(70|78)\b/, f);
  }
  assert.equal(existsSync(new URL("../pages/AccountPage.jsx", import.meta.url)), false);
});
