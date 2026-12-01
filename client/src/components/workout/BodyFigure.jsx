// ONE body picture (front + back) lit with every muscle you trained. See utils/bodyFigure.js for the shapes; red = main muscle, orange = helper,
// a deeper colour = more sets. `levels` = { [regionId]: { level, sets } } (utils/muscleProgress.muscleReport(...).levels).
import { useMemo } from "react";
import { FIGURE, FIGURE_COLORS as C, figureFills } from "../../utils/bodyFigure";

export default function BodyFigure({ levels, label = "Muscles trained" }) {
  const fills = useMemo(() => figureFills(levels), [levels]);
  return (
    <svg className="hp-figure" viewBox={FIGURE.viewBox} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      <rect width={FIGURE.width} height={FIGURE.height} rx="18" fill={C.bg} />
      {FIGURE.silhouette.map((d, i) => <path key={i} d={d} fill={C.body} stroke={C.body} strokeWidth="1" strokeLinejoin="round" />)}
      {FIGURE.regions.map((r, i) => <path key={`${r.view}-${r.id}-${i}`} d={r.d} fill={fills[r.id].fill} fillOpacity={fills[r.id].opacity} stroke={C.line} strokeWidth="1.2" strokeLinejoin="round" />)}
      {FIGURE.labels.map((l) => <text key={l.text} x={l.x} y={l.y} fill={C.label} fontSize="12" textAnchor="middle" letterSpacing="2">{l.text}</text>)}
    </svg>
  );
}
