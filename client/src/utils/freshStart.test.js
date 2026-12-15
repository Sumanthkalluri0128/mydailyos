import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { freshStartMessage, FRESH_TITLE } from "./freshStartText.js";

test("the confirm text says what stays, what resets and the day it starts from", () => {
  const m = freshStartMessage("2026-12-14");
  assert.match(m, /2026-12-14/);
  assert.match(m, /Stays: all your logs and history/);
  assert.match(m, /Resets: targets, plan, coach, predictions, XP, badges, streaks/);
  assert.equal(FRESH_TITLE, "Start fresh?");
});

test("the reset always sends confirm:true and only forgets saved reads (never the write queue)", () => {
  const src = fs.readFileSync(new URL("./freshStart.js", import.meta.url), "utf8");
  assert.match(src, /confirm: true/);
  assert.match(src, /clearSavedReads/);
  assert.doesNotMatch(src, /wipeAll|dropQueued|QUEUE_KEY|IDMAP/);
  const off = fs.readFileSync(new URL("../offline/offlineApi.js", import.meta.url), "utf8");
  const body = off.slice(off.indexOf("export async function clearSavedReads"), off.indexOf("export async function wipeAll"));
  assert.match(body, /CACHE_PREFIX/);
  assert.doesNotMatch(body, /QUEUE_KEY|IDMAP_KEY|DROPPED_KEY/);
});
