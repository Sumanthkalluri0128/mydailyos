import test from "node:test";
import assert from "node:assert/strict";
import { FIGURE, FIGURE_REGION_IDS } from "./bodyFigure.js";

// Parse the traced body outline ("M x y L x y ... Z") into polygons.
const outline = FIGURE.silhouette.split("Z").map((part) => (part.match(/-?\d+(\.\d+)?/g) || []).map(Number)).filter((n) => n.length >= 6)
  .map((n) => Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i], n[2 * i + 1]]));
const inside = (x, y) => outline.some((poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
});
// Distance from a point to the body outline: a muscle may touch the edge of the body, but must not sit away from it.
const edgeDistance = (x, y) => {
  let best = Infinity;
  for (const poly of outline) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return best;
};
const onBody = (x, y) => inside(x, y) || edgeDistance(x, y) <= 8;
// The points a path passes through (the end of each segment), with the mirrored copy applied.
const anchors = (shape) => {
  const nums = (shape.d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const pts = [[nums[0], nums[1]]];
  for (let i = 2; i + 5 < nums.length + 0; i += 6) pts.push([nums[i + 4], nums[i + 5]]);
  if (!shape.transform) return pts;
  const tx = Number(/translate\((-?\d+)/.exec(shape.transform)[1]);
  return pts.map(([x, y]) => [tx - x, y]);
};

test("the body outline is present", () => {
  assert.ok(outline.length === 2, "one outline for the front body and one for the back");
});

test("every muscle highlight sits on the body, not on the black background", () => {
  for (const region of FIGURE.regions) {
    for (const shape of region.shapes) {
      const pts = anchors(shape);
      const off = pts.filter(([x, y]) => !onBody(x, y));
      // The overlay is also clipped to the outline when drawn; this catches a shape drawn in the wrong place.
      assert.ok(off.length === 0, `${region.id}: ${off.length}/${pts.length} points are outside the body`);
    }
  }
});

test("every region is drawn on both sides of its body", () => {
  for (const id of FIGURE_REGION_IDS) {
    const region = FIGURE.regions.find((r) => r.id === id);
    assert.ok(region && region.shapes.length >= 2 && region.shapes.length % 2 === 0, `${id} needs a left and a right shape`);
  }
});
