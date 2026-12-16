// ONE kcal calculation: the Gym log / CSV (gymMath.setKcal) and the workout number (energy.sessionKcalParts) must agree on the shared fixture sets.
// Twin of flexfit-mobile/src/utils/__tests__/kcalOneModel.test.ts, same fixture file.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { setKcal } from "./gymMath.js";
import { sessionKcal, sessionKcalParts } from "./energy.js";

const fx = JSON.parse(fs.readFileSync(new URL("./session-kcal-fixtures.json", import.meta.url), "utf8"));
const cases = [...fx.cases, fx.userSession];

for (const c of cases) {
  test(`one kcal model for sets: ${c.name.slice(0, 50)}: Gym-log set kcal sums to the energy model (only per-set 0.1 rounding apart)`, () => {
    const gym = c.sets.reduce((n, s) => n + setKcal({ cat: s.cat, name: s.name, unit: s.unit }, { kg: 0, reps: s.reps, pace: s.pace, incline: s.incline }, c.kg), 0);
    const model = sessionKcalParts({ sets: c.sets, kg: c.kg, countedMinutes: 0 }).setsKcal;
    assert.ok(Math.abs(gym - model) <= 0.05 * c.sets.length + 0.05, `${gym} vs ${model}`);
  });
}
test("the CSV example: 10 reps bench at the 70 kg default is 4.3 kcal (work 3.06 + rest 1.23)", () => {
  assert.equal(setKcal({ cat: "Chest", name: "Bench press, flat", unit: "reps" }, { kg: 40, reps: 10 }, 70), 4.3);
});
test("the screenshot workout is 115 kcal (fixture total) and the food credit follows from it: 81 on a sedentary plan", () => {
  const u = fx.userSession;
  assert.equal(sessionKcal({ sets: u.sets, kg: u.kg, countedMinutes: u.countedMinutes }), u.expect.total);
  assert.equal(Math.round(0.7 * u.expect.total), 81);
});
