import test from "node:test";
import assert from "node:assert/strict";
import { FIGURE, FIGURE_COLORS, FIGURE_REGION_IDS, figureFills } from "./bodyFigure.js";

test("primary and secondary anatomy highlights are both clearly visible", () => {
  const levels = {
    "chest-mid": { level: "primary", sets: 3 },
    "delt-side": { level: "secondary", sets: 2 },
  };
  const fills = figureFills(levels);
  assert.equal(fills["chest-mid"].fill, FIGURE_COLORS.primary);
  assert.equal(fills["delt-side"].fill, FIGURE_COLORS.secondary);
  assert.ok(fills["chest-mid"].fillOpacity >= 0.45, "primary fill must be bright enough");
  assert.ok(fills["delt-side"].fillOpacity >= 0.40, "secondary fill must remain clearly visible");
  assert.notEqual(FIGURE_COLORS.primary, FIGURE_COLORS.secondary);
  assert.equal(fills["chest-mid"].stroke, "none", "avoid distracting outlines between adjacent muscle compartments");
  assert.equal(fills["delt-side"].stroke, "none");
});

test("all existing muscle IDs have a renderable region", () => {
  const ids = new Set(FIGURE.regions.map((region) => region.id));
  for (const id of FIGURE_REGION_IDS) assert.ok(ids.has(id), `missing anatomy region: ${id}`);
});
