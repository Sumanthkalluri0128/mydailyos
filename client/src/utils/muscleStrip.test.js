// Muscle pictures on the website's Today card, History cards and workout summary: what each screen feeds to the shared picturesFor, and that the screens mount the strip.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { picturesFor, dayExercises } from "./muscleMap.js";
import { trainedExercises, recordExercises, finishActive } from "./workoutStore.js";
import { customToDays } from "./customPlans.js";
import { DAYS } from "../data/workoutPlan.js";

const fx = JSON.parse(readFileSync(new URL("./plan-estimate-fixture.json", import.meta.url), "utf8"));
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const files = (r) => r.pics.map((p) => new URL(`../../public/muscles/${p.file}.webp`, import.meta.url));

test("Today card: a normal strength day shows at least one muscle image, and the file exists", () => {
  const day = DAYS.find((d) => d.kind === "strength");
  const r = picturesFor(dayExercises(day), 1);
  assert.equal(r.pics.length, 1); assert.equal(r.empty, false);
  for (const f of files(r)) assert.ok(existsSync(f));
});

test("Today card: a custom-plan day (built on the web) shows muscle images too", () => {
  const day = customToDays({ id: "p", name: "n", days: [{ ...fx.plan.days[0], items: fx.plan.days[0].items.map((i) => ({ ...i, unit: i.unit === "seconds" ? "sec" : i.unit })) }] }, () => null, fx.kg).find((d) => d.blocks.some((b) => b.type === "sets"));
  const r = picturesFor(dayExercises(day), 4);
  assert.ok(r.pics.length >= 1); assert.equal(r.empty, false);
});

test("Today card: a rest day says 'no muscle work'", () => {
  const rest = DAYS.find((d) => d.kind === "rest") || { id: "r", kind: "rest", blocks: [{ id: "c", type: "check", items: [] }] };
  const r = picturesFor(dayExercises(rest), 1);
  assert.equal(r.empty, true); assert.deepEqual(r.pics, []);
});

const live = (sets) => ({ id: "a", date: "2026-11-02", startedAt: 0, pausedMs: 0, pausedAt: 0, lastActiveAt: 0, sets, checks: {}, skipped: {}, modes: {} });
const item = (id, name, cat) => ({ id, name, cat, timed: false, alts: [], targets: [] });
const day = { id: "t", n: 1, title: "t", kind: "strength", blocks: [{ id: "main", type: "sets", items: [item("bench", "Barbell Bench Press", "Chest"), item("lat", "Lat Pulldown", "Back"), item("sq", "Barbell Squat", "Legs")] }] };

test("workout summary: only the exercises actually trained (ticked sets) get pictures", () => {
  const a = live({ bench: [{ w: 0, r: 8, done: true }, { w: 0, r: 8, done: true }, { w: 0, r: 8, done: false }], lat: [{ w: 0, r: 10, done: false }], sq: [] });
  const trained = trainedExercises(a, day, {});
  assert.deepEqual(trained.map((e) => [e.name, e.sets]), [["Barbell Bench Press", 2]]);
  const r = picturesFor(trained, 4);
  assert.ok(r.pics.length >= 1);
  assert.ok(!r.tally["lats"] && !r.tally["quad-outer"]);
});

test("History card: a saved record's trained exercises give pictures; an empty record gives 'no muscle work'", () => {
  const a = live({ bench: [{ w: 60, r: 8, done: true }], lat: [{ w: 40, r: 10, done: true }], sq: [] });
  const rec = finishActive(a, day, { swaps: {}, weightKg: 78.7, feel: "good", notes: "", now: 60 * 60000 });
  const ex = recordExercises(rec);
  assert.equal(ex.length, 2);
  assert.ok(picturesFor(ex, 2).pics.length >= 1);
  assert.equal(picturesFor(recordExercises({ exercises: [] }), 2).empty, true);
});

test("the screens mount the strip: Today card, History card, workout summary", () => {
  const page = read("../pages/WorkoutPlanPage.jsx"), view = read("../components/workout/SessionView.jsx");
  assert.ok(page.includes("<MuscleStrip exercises={dayExercises(shownDay)}"));
  assert.ok(page.includes("<MuscleStrip exercises={recordExercises(s)}"));
  assert.ok(view.includes("<MuscleStrip exercises={trainedExercises(active, day, swaps)}"));
  const strip = read("../components/workout/MuscleStrip.jsx");
  const figure = read("../components/workout/BodyFigure.jsx");
  assert.ok(strip.includes("<BodyFigure levels={levels}"));
  assert.ok(strip.includes("picturesFor(exercises, max)"));
  assert.ok(figure.includes("muscle-body-base.webp"));
  assert.ok(figure.includes("FIGURE.regions.map"));
  assert.ok(existsSync(new URL("../../public/muscle-body-base.webp", import.meta.url)));
  assert.ok(strip.includes("No muscle work"));
});
