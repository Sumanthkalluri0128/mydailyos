// A single high-detail, faceless male anatomy image (front + back). Translucent SVG
// overlays keep the illustration's muscle texture visible while workout data selects regions.
import { useMemo } from "react";
import { FIGURE, FIGURE_COLORS as C, figureFills } from "../../utils/bodyFigure";

function FigureDefs() {
  return (
    <defs>
      <linearGradient id="figurePrimary" x1="0" y1="0" x2=".7" y2="1">
        <stop offset="0" stopColor="#ff7183" /><stop offset=".42" stopColor="#ed3153" /><stop offset="1" stopColor="#bd153b" />
      </linearGradient>
      <linearGradient id="figureSecondary" x1="0" y1="0" x2=".7" y2="1">
        <stop offset="0" stopColor="#ffc45e" /><stop offset=".48" stopColor="#f59e0b" /><stop offset="1" stopColor="#d97706" />
      </linearGradient>
    </defs>
  );
}

export default function BodyFigure({ levels, label = "Muscles trained", className = "", width, showLabels = true }) {
  const fills = useMemo(() => figureFills(levels), [levels]);
  const style = width ? { width: `${width}px` } : undefined;
  return (
    <svg className={`hp-figure muscle-body-figure ${className}`} style={style} viewBox={FIGURE.viewBox} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      <FigureDefs />
      <image href="/muscle-body-base.webp" x="0" y="0" width={FIGURE.width} height={FIGURE.height} preserveAspectRatio="none" />
      {FIGURE.regions.map((r, i) => fills[r.id].worked ? (
        <path key={`${r.view}-${r.id}-${i}`} d={r.d} fill={fills[r.id].fill} fillOpacity={fills[r.id].opacity * (fills[r.id].level === "secondary" ? 0.44 : 0.52)} stroke="#161d28" strokeOpacity=".32" strokeWidth=".8" strokeLinejoin="round" />
      ) : null)}
      {showLabels && FIGURE.labels.map((l) => <text key={l.text} x={l.x} y={l.y} fill={C.label} fontSize="12" textAnchor="middle" letterSpacing="2">{l.text}</text>)}
    </svg>
  );
}
