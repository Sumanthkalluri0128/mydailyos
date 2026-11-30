import test from "node:test";
import assert from "node:assert/strict";
import { setMainWeight, overlayBody, mainKgOn, mainKgNow, getMainWeight } from "./mainWeight.js";
import { bodyKgOn } from "./gymMath.js";

test("gym body weight comes only from the main weight", () => {
  setMainWeight({ logs: [{ date: "2026-11-20", weightKg: 70 }, { date: "2026-11-28", weightKg: 68.5 }], profileKg: 80 });
  const gym = [
    { id: "b1", at: 1, date: "2026-11-20", weightKg: 99, bodyFat: 15, sites: {} },   // a weight typed in the gym log long ago: ignored
    { id: "b2", at: 2, date: "2026-11-25", weightKg: 99, sites: {} },                 // old weight-only record: dropped
    { id: "b3", at: 3, date: "2026-11-26", sites: { waist: 80 } },
  ];
  const out = overlayBody(gym, getMainWeight());
  assert.equal(out.find((b) => b.id === "b1").weightKg, 70);
  assert.ok(!out.find((b) => b.id === "b2"));
  assert.equal(out.find((b) => b.date === "2026-11-28").fromMain, true);
  assert.equal(bodyKgOn(out, "2026-11-27"), 70);
  assert.equal(bodyKgOn(out, "2026-11-29"), 68.5);
  assert.equal(mainKgNow(), 68.5);
  assert.equal(mainKgOn("2026-11-21"), 70);
});

test("falls back to the profile weight, then to nothing", () => {
  setMainWeight({ logs: [], profileKg: 75 });
  assert.equal(mainKgNow(), 75);
  assert.equal(overlayBody([], getMainWeight(), "2026-11-30")[0].weightKg, 75);
  setMainWeight({ logs: [], profileKg: null });
  assert.equal(mainKgNow(), null);
  assert.deepEqual(overlayBody([], getMainWeight(), "2026-11-30"), []);
});
