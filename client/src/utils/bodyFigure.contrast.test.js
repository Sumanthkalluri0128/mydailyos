import test from "node:test";
import assert from "node:assert/strict";
import { FIGURE_COLORS, figureFills } from "./bodyFigure.js";

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

test("main muscle is stronger than secondary and the two hues are clearly different", () => {
  const f = figureFills({ lats: { level: "primary" }, calves: { level: "secondary" } });
  assert.ok(f.lats.fillOpacity > f.calves.fillOpacity, "main must be more opaque than secondary");
  assert.ok(f.lats.fillOpacity >= 0.8);
  const [r1, , b1] = rgb(FIGURE_COLORS.primary), [r2, , b2] = rgb(FIGURE_COLORS.secondary);
  assert.ok(r1 > 200 && b1 < 120, "main is red");
  assert.ok(r2 < 80 && b2 > 200, "secondary is blue");
  assert.ok(Math.abs(lum(FIGURE_COLORS.primary) - lum(FIGURE_COLORS.secondary)) > 0.1, "different brightness too");
});
