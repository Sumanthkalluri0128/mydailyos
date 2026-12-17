// Website side of the ONE body store: the Gym log reads tape and body fat from the shared store (like body weight), shows pending offline entries once,
// uses the same body-fat formula as the server, and the shared module is the copy the server has.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "./bodyTape.js";
import * as G from "./gymMath.js";
import { overlayBody, setMainWeight, getMainWeight } from "./mainWeight.js";
import { getMainTape, setMainTapeRows, addPendingTape, setTapeMigrated, resetMainTape } from "./mainTape.js";

const rowsOf = (...r) => r.map(([type, date, value, at]) => ({ type, date, value, createdAt: at || `${date}T09:00:00Z` }));
const fresh = () => { resetMainTape(); setMainWeight({ logs: [], profileKg: 0 }); };

test("both body-fat estimates give the same number for the same input", () => {
  for (const sex of ["male", "female", undefined]) {
    for (const [h, w, n, hip] of [[173, 89, 37, 99], [160, 70, 31, 95], [185, 100, 41, 105], [150, 60, 28, 88]]) {
      const a = { sex, heightCm: h, waistCm: w, neckCm: n, hipCm: hip };
      assert.equal(G.navyBodyFat(a), T.navyBodyFat(a), JSON.stringify(a));
    }
  }
  assert.equal(G.navyBodyFat({ sex: undefined, heightCm: 173, waistCm: 89, neckCm: 37 }), 21, "sex not set counts as male here too (it returned nothing before)");
});

test("a waist saved anywhere shows in the Gym log; local Gym log tape is ignored once migrated, and shown until then", () => {
  fresh();
  const local = [{ id: "b1", at: 5, date: "2026-12-10", sites: { waist: 95, calf: 40 }, bodyFat: 25 }];
  assert.deepEqual(overlayBody(local, getMainWeight())[0].sites, { waist: 95, calf: 40 }, "nothing loaded yet: nothing seems lost");
  setMainTapeRows(rowsOf(["waist", "2026-12-10", 89], ["armL", "2026-12-10", 33], ["bodyFat", "2026-12-10", 18], ["waist", "2026-12-12", 88]));
  assert.equal(getMainTape().keepLocal, true, "loaded but not migrated yet");
  assert.deepEqual(overlayBody(local, getMainWeight())[0].sites, { waist: 89, calf: 40, bicepL: 33 });
  setTapeMigrated(true);
  const out = overlayBody(local, getMainWeight());
  assert.deepEqual(out.find((b) => b.date === "2026-12-10").sites, { waist: 89, bicepL: 33 });
  assert.equal(out.find((b) => b.date === "2026-12-10").bodyFat, 18);
  assert.equal(out.find((b) => b.date === "2026-12-12").fromMain, true);
  assert.equal(G.latestOf(out, "waist").value, 88, "Progress and the stats read the shared value");
});

test("a note alone keeps its day; an empty old record disappears", () => {
  fresh(); setMainTapeRows([]); setTapeMigrated(true);
  const out = overlayBody([{ id: "n", at: 1, date: "2026-12-01", sites: {}, note: "fasted" }, { id: "e", at: 1, date: "2026-12-02", sites: { waist: 90 } }], getMainWeight());
  assert.deepEqual(out.map((b) => b.id), ["n"]);
});

test("an offline entry shows at once, never twice, and the server copy replaces it", () => {
  fresh(); setMainTapeRows([]); setTapeMigrated(true);
  addPendingTape([{ type: "waist", date: "2026-12-17", value: 90, measuredAt: "2026-12-17T10:00:00.000Z" }]);
  assert.equal(getMainTape().pending, 1);
  assert.equal(getMainTape().view.byDate["2026-12-17"].sites.waist, 90);
  addPendingTape([{ type: "waist", date: "2026-12-17", value: 89, measuredAt: "2026-12-17T10:05:00.000Z" }]);   // edited again before syncing: still one pending reading
  assert.equal(getMainTape().pending, 1);
  assert.equal(getMainTape().view.byDate["2026-12-17"].sites.waist, 89);
  setMainTapeRows(rowsOf(["waist", "2026-12-17", 80, "2026-12-17T08:00:00Z"]));              // the server does not have it yet (an older row): the pending one still shows
  assert.equal(getMainTape().view.byDate["2026-12-17"].sites.waist, 89);
  setMainTapeRows(rowsOf(["waist", "2026-12-17", 89, "2026-12-17T10:06:00Z"]));              // the queue delivered it: the server row is the one shown
  assert.equal(getMainTape().pending, 0);
  assert.equal(Object.keys(getMainTape().view.byDate).length, 1);
  assert.equal(getMainTape().view.byDate["2026-12-17"].sites.waist, 89);
});

test("the website's shared module is the same file the server uses", () => {
  const strip = (s) => s.replace(/\r/g, "");
  const web = strip(readFileSync(new URL("./bodyTape.js", import.meta.url), "utf8"));
  const server = strip(readFileSync(new URL("../../../server/lib/bodyTape.js", import.meta.url), "utf8"));
  const names = (s) => [...s.matchAll(/^(?:async )?function (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(names(web), names(server));
});
