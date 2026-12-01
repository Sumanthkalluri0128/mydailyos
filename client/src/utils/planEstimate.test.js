// The plan builder's numbers (planKit.dayEstimate) are the shared estimator's: the same minutes and kcal the phone shows for the same plan day.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayEstimate, weekKcal, kitKcal, mainKcal, WARM, COOL } from "./planKit.js";
import { KIT_MET, plannedDayEstimate } from "./energy.js";
import { customToDays } from "./customPlans.js";

const fx = JSON.parse(readFileSync(new URL("./plan-estimate-fixture.json", import.meta.url), "utf8"));
const d1 = fx.plan.days[0];
const planDay = { ...d1, items: d1.items.map((i) => ({ ...i, unit: i.unit === "seconds" ? "sec" : i.unit })) };
const lib = () => null;

test("the builder shows 38 min and 151 kcal for the fixture day: the same numbers as the server and the phone", () => {
  const e = dayEstimate(planDay, fx.kg, lib);
  assert.deepEqual([e.warmMin, e.mainMin, e.coolMin, e.totalMin], [4, 32, 3, 38]);
  assert.deepEqual([e.warmKcal, e.mainKcal, e.coolKcal, e.totalKcal], [13, 130, 7, 151]);
});

test("no weight: minutes still show, kcal are null (the screens say calculating), never a 70 kg number", () => {
  for (const kg of [undefined, null, 0, NaN]) {
    const e = dayEstimate(planDay, kg, lib);
    assert.equal(e.totalMin, 38); assert.equal(e.totalKcal, null); assert.equal(e.mainKcal, null);
    assert.equal(kitKcal(WARM[0], kg), null); assert.equal(mainKcal(planDay.items[0], kg, null), null);
  }
  assert.equal(weekKcal({ days: [planDay] }, 0, lib), null);
  assert.equal(weekKcal({ days: [planDay] }, fx.kg, lib), 151);
});

test("the kit table the phone reads (KIT_MET) is the plan kit's: same ids, same intensities", () => {
  const all = [...WARM, ...COOL];
  assert.equal(Object.keys(KIT_MET).length, all.length);
  for (const k of all) assert.equal(KIT_MET[k.id], k.met, k.id);
});

test("planKit.dayEstimate is exactly energy.plannedDayEstimate (one formula)", () => {
  const main = planDay.items.map((i) => ({ cat: i.cat, name: i.name, unit: i.unit, sets: i.sets, reps: i.reps }));
  assert.deepEqual(dayEstimate(planDay, 90, lib), plannedDayEstimate({ main, warm: planDay.warm, cool: planDay.cool, kg: 90 }));
});

test("the library's unit and category fill in what a saved item does not carry", () => {
  const bare = { items: [{ id: "x", name: "Plank", sets: 3, reps: "45" }], warm: [], cool: [] };
  const withLib = dayEstimate(bare, 80, () => ({ unit: "sec", cat: "Core" }));
  const without = dayEstimate(bare, 80, lib);
  assert.ok(withLib.mainMin >= 5 && withLib.mainMin <= 6);            // 3 holds of 45 s + 60 s rest
  assert.ok(without.mainMin > withLib.mainMin);                       // read as 45 reps it would be much longer: the unit matters
});

test("customToDays (the live web plan) uses the same estimate for the warm-up minutes it shows", () => {
  const days = customToDays({ id: "p", name: "n", days: [{ ...d1, items: planDay.items }] }, lib, undefined);
  const day = days.find((x) => x.blocks.some((b) => b.id === "warm"));
  assert.ok(day);
  assert.equal(day.blocks.find((b) => b.id === "warm").minutes, "4 min");
});

test("the live web day (Today / My plan) carries the builder's numbers; without a weight its kcal is null, not 70 kg", () => {
  const plan = { id: "p", name: "n", days: [{ ...d1, items: planDay.items }] };
  const withKg = customToDays(plan, lib, fx.kg).find((x) => x.kcal != null);
  assert.equal(withKg.kcal, 151); assert.equal(withKg.minutes, "38");
  const noKg = customToDays(plan, lib, undefined).find((x) => x.blocks.some((b) => b.id === "warm"));
  assert.equal(noKg.kcal, null); assert.equal(noKg.minutes, "38");
});
