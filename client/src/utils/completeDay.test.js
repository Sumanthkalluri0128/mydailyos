import test from "node:test";
import assert from "node:assert/strict";
import { DAY_PATH, dayCompleteOverlay, dayCompleteHint } from "./completeDay.js";
import { isQueueable } from "../offline/offlineApi.js";

test("the tick can be saved offline", () => {
  assert.equal(isQueueable("PUT", `http://x.test${DAY_PATH}`), isQueueable("PUT", "http://x.test/api/food-logs/abc"));
});

test("a waiting tick shows on its own day only, the last tap winning", () => {
  const op = (date, complete) => ({ method: "PUT", url: `http://x.test${DAY_PATH}`, body: JSON.stringify({ date, complete }) });
  const ops = [op("2026-12-01", true), op("2026-12-01", false), op("2026-12-02", true)];
  assert.deepEqual(dayCompleteOverlay({ complete: null, needed: 4 }, ops, "2026-12-01"), { complete: false, needed: 4 });
  assert.equal(dayCompleteOverlay(null, ops, "2026-12-02").complete, true);
  assert.equal(dayCompleteOverlay(null, ops, "2026-12-03"), null);
});

test("says how many more complete days are needed", () => {
  assert.match(dayCompleteHint({ needed: 4 }, "2026-12-01", "2026-12-01"), /^4 more complete days needed/);
  assert.match(dayCompleteHint({ needed: 1 }, "2026-12-01", "2026-12-01"), /^1 more complete day needed/);
  assert.match(dayCompleteHint({ needed: 10, countsFrom: "2026-12-15", complete: true }, "2026-12-01", "2026-12-01"), /Counting starts 2026-12-15\. Today counts from tomorrow\./);
  assert.equal(dayCompleteHint(null, "2026-12-01", "2026-12-01"), "");
});
