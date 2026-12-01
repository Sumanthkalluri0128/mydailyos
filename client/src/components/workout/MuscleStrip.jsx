// One reusable anatomical illustration for workout plans, live sessions and summaries.
// The highlighted regions are derived from the exact same exercise-to-muscle tally as the history views.
import { useMemo } from "react";
import { MUSCLE_LEGEND, groupsOf, picturesFor, summaryLine } from "../../utils/muscleMap";
import BodyFigure from "./BodyFigure";
import { FIGURE_REGION_IDS } from "../../utils/bodyFigure";

export default function MuscleStrip({ exercises, max = 1, label = "Muscles", emptyText = "No muscle work", legend = true }) {
  const { tally, empty, fallback } = useMemo(() => picturesFor(exercises, max), [exercises, max]);
  if (empty) return <p className="wp-muted wp-small mm-none" aria-label={`${label}: ${emptyText}`}>{emptyText}</p>;
  const levels = fallback ? Object.fromEntries(FIGURE_REGION_IDS.map((id) => [id, { level: "secondary", sets: 1 }])) : tally;
  const line = summaryLine(tally) || groupsOf(tally).map((g) => g.label).join(", ") || (fallback ? "Full body" : "");
  const compact = max <= 1;
  return (
    <div className={`mm-strip${compact ? " compact" : ""}`} aria-label={`${label}: ${line}`}>
      <div className="mm-strip-pics">
        <div className="mm-strip-figure">
          <BodyFigure levels={levels} label={`${label}: ${line}`} />
        </div>
        {!!line && <span className="mm-strip-line wp-muted wp-small">{line}</span>}
      </div>
      {legend && (
        <div className="mm-strip-legend" aria-hidden="true">
          {MUSCLE_LEGEND.map(([k, t, col]) => <span key={k}><i style={{ background: col }} />{t}</span>)}
          <span><i style={{ background: "#E0A582" }} />Not worked</span>
        </div>
      )}
    </div>
  );
}
