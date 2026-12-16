import test from "node:test";
import assert from "node:assert/strict";
import { keptMealsNote } from "./plannedDay.js";

// Same cases as flexfit-mobile/src/utils/__tests__/plannedDay.test.ts: web and phone word the result the same way.
test("keptMealsNote: says nothing when nothing was kept", () => {
  assert.equal(keptMealsNote([]), "");
  assert.equal(keptMealsNote(undefined), "");
  assert.equal(keptMealsNote(null), "");
});
test("keptMealsNote: names one kept meal", () => { assert.equal(keptMealsNote(["lunch"]), "Kept your lunch as it is"); });
test("keptMealsNote: several, in meal order whatever order the server sent", () => {
  assert.equal(keptMealsNote(["dinner", "breakfast"]), "Kept your breakfast and dinner as it is");
});
test("keptMealsNote: ignores anything that is not a meal", () => { assert.equal(keptMealsNote(["brunch", "snacks"]), "Kept your snacks as it is"); });
