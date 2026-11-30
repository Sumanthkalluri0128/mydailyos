// A compact muscle picture strip for any workout screen: the muscle image library (public/muscles), red = main muscle, orange = helper (same legend as the week view).
// `exercises` = the PLANNED exercises on plan screens (muscleMap.dayExercises) or the ones actually TRAINED on summaries and History (workoutStore.trainedExercises / recordExercises).
// Light on purpose: images lazy-load, have a fixed aspect ratio (no layout jump), and only as many as the screen asks for (max 1 on a card, up to 4 on a detail screen).
import { useMemo } from "react";
import { MUSCLE_LEGEND, picturesFor, summaryLine } from "../../utils/muscleMap";
import { MusclePic } from "./MuscleMap";

export default function MuscleStrip({ exercises, max = 1, label = "Muscles", emptyText = "No muscle work", legend = true }) {
  const { pics, tally, empty } = useMemo(() => picturesFor(exercises, max), [exercises, max]);
  if (empty) return <p className="wp-muted wp-small mm-none" aria-label={`${label}: ${emptyText}`}>{emptyText}</p>;
  const line = summaryLine(tally);
  const compact = max <= 1;
  return (
    <div className={`mm-strip${compact ? " compact" : ""}`} aria-label={`${label}: ${pics.map((p) => p.label).join(", ")}`}>
      <div className="mm-strip-pics">
        {pics.map((p) => (
          <figure key={p.key} className="mm-shot">
            <MusclePic file={p.file} label={`${p.label} highlighted`} />
            {!compact && <figcaption>{p.label}</figcaption>}
          </figure>
        ))}
        {compact && line ? <span className="mm-strip-line wp-muted wp-small">{line}</span> : null}
      </div>
      {legend && (
        <div className="mm-strip-legend" aria-hidden="true">
          {MUSCLE_LEGEND.map(([k, t, col]) => <span key={k}><i style={{ background: col }} />{t}</span>)}
        </div>
      )}
    </div>
  );
}
