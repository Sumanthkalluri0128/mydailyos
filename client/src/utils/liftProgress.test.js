import test from "node:test";
import assert from "node:assert/strict";
import { liftChart, overviewView, sinceStartedText, plateauTip, plateauTitle, progressSentence, verdictChip } from "./liftProgress.js";

const win = (score, weightKg, reps, sessions = 3) => ({ sessions, score, weightKg, reps });
const prog = (o = {}) => ({ verdict: "up", pct: 5.3, metric: "e1rm", windowDays: 28, recent: win(80, 60, 10), prior: win(76, 60, 8), needMore: 0, needHistory: false, plateau: null, newBest: false, ...o });
const lift = (o = {}) => ({ id: "bench", name: "Bench", mode: "total", series: [], progress: prog(), ...o });
const show = (kg) => `${kg} kg`;
const pts = (scores) => scores.map((score, i) => ({ date: `2026-11-0${i + 1}`, score }));

test("the pill for each verdict", () => {
  assert.equal(verdictChip(lift()).text, "\u25B2 Progressing +5%");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "down", pct: -6.2 }) })).text, "\u25BC Down \u22126%");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "same", pct: 0.4 }) })).text, "= Same");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "same", plateau: { weeks: 3 } }) })).text, "= Same \u00B7 3 weeks");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "unknown", pct: null, needMore: 2 }) })).text, "Need 2 more days");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "unknown", pct: null, needMore: 1 }) })).text, "Need 1 more day");
  assert.equal(verdictChip(lift({ progress: prog({ verdict: "unknown", pct: null, needHistory: true }) })).text, "Building history");
  assert.equal(verdictChip({ id: "x" }), null);   // older server
});

test("says why: same weight, more reps", () => {
  assert.equal(progressSentence(lift(), show), "Same 60 kg as 4 weeks ago, but 8 reps became 10. That\u2019s the +5%.");
  assert.match(progressSentence(lift({ progress: prog({ recent: win(90, 70, 8) }) }), show), /60 kg \u00D7 8 to 70 kg \u00D7 8/);
  assert.match(progressSentence(lift({ progress: prog({ verdict: "same" }) }), show), /about the same as 4 weeks ago/);
  assert.match(progressSentence(lift({ progress: prog({ verdict: "down", pct: -8, recent: win(70, 55, 8) }) }), show), /60 kg \u00D7 8 to 55 kg \u00D7 8/);
  assert.equal(progressSentence(lift({ progress: prog({ verdict: "unknown", needMore: 2 }) }), show), "Log 2 more days in the last 4 weeks and this will show whether you are progressing.");
  assert.equal(progressSentence({ id: "x" }, show), "");
});

test("plateau nudge fits the exercise", () => {
  assert.match(plateauTip("total", false), /add 2 kg/);
  assert.match(plateauTip("each", false), /add 1 kg/);
  assert.match(plateauTip("assist", false), /2 kg less help/);
  assert.match(plateauTip("bw", true), /one more rep/);
  assert.equal(plateauTitle("Lat pulldown", 3), "Lat pulldown has stayed the same for 3 weeks");
});

test("the headline card", () => {
  const o = (x = {}) => ({ status: "up", pct: 4.2, lifts: 8, up: 5, same: 2, down: 1, windowDays: 28, ...x });
  assert.deepEqual([overviewView(o()).big, overviewView(o()).sub], ["\u25B2 +4%", "over the last 4 weeks"]);
  assert.equal(overviewView(o({ status: "down", pct: -6.4 })).big, "\u25BC \u22126%");
  assert.equal(overviewView(o({ status: "same", pct: 0.5 })).big, "= Steady");
  assert.equal(overviewView(o({ status: "unknown", lifts: 0, pct: null })).tone, "wait");
  assert.match(overviewView(o({ lifts: 1 })).note, /Based on 1 lift/);
  assert.equal(overviewView(null), null);
});

test("the line chart marks the best day, keeps small changes small, needs two days", () => {
  const c = liftChart(lift({ series: pts([70, 72, 74, 78]), progress: prog({ newBest: true }) }));
  assert.equal(c.bestLabel, "New best 78 kg");
  assert.ok(c.points[3].y < c.points[0].y);
  assert.equal(liftChart(lift({ series: pts([80, 70, 72]) })).bestLabel, "Best 80 kg");
  assert.equal(new Set(liftChart(lift({ series: pts([60, 60, 60]) })).points.map((p) => p.y)).size, 1);
  const small = liftChart(lift({ series: pts([80, 81]) }));
  assert.ok(Math.abs(small.points[0].y - small.points[1].y) < 40);
  assert.equal(liftChart(lift({ series: pts([70]) })), null);
  assert.equal(liftChart(lift({ series: pts([10, 14]), progress: prog({ metric: "reps" }) })).bestLabel, "Best 14 reps");
});

test("3 months and since you started have their own headline", () => {
  const head = (x = {}) => ({ status: "up", pct: 12.4, lifts: 5, up: 4, same: 1, down: 0, unknown: 2, windowDays: 91, ...x });
  const o = { status: "up", pct: 4.2, lifts: 8, up: 5, same: 2, down: 1, windowDays: 28, periods: { "3m": head(), all: head({ pct: 38.2 }) } };
  assert.deepEqual([overviewView(o, "m3").big, overviewView(o, "m3").sub], ["\u25B2 +12%", "over the last 3 months"]);
  assert.deepEqual([overviewView(o, "all").big, overviewView(o, "all").sub], ["\u25B2 +38%", "since you started"]);
  assert.equal(overviewView({ ...o, periods: undefined }, "all"), null);            // older server
  assert.equal(overviewView({ ...o, periods: { "3m": head(), all: head({ status: "unknown", lifts: 0, pct: null }) } }, "all").tone, "wait");
});

test("since you started, per lift", () => {
  const a = (verdict, pct) => lift({ progress: prog({ allTime: { verdict, pct, since: "2026-03-12" } }) });
  const f = () => "12 Mar";
  assert.equal(sinceStartedText(a("up", 38.2), f), "Since you started (12 Mar): +38%");
  assert.equal(sinceStartedText(a("down", -5.1), f), "Since you started (12 Mar): \u22125%");
  assert.equal(sinceStartedText(a("same", 0.2), f), "Since you started (12 Mar): about the same");
  assert.equal(sinceStartedText(lift(), f), "");
});

test("the all-time chart uses every logged day", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ date: `2026-10-${i + 1}`, score: 60 + i }));
  assert.equal(liftChart(lift({ series: many })).points.length, 7);
  const all = liftChart(lift({ series: many }), { all: true });
  assert.equal(all.points.length, 12);
  assert.equal(all.title, "Estimated max, all 12 logged days");
});
