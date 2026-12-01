// A restrained focus heat-map over the shaded male anatomy base.
// Small radial glows avoid the clumsy, oversized overlay regions from the previous version.
import { useMemo } from "react";
import { FIGURE, FIGURE_COLORS as C, figureFills } from "../../utils/bodyFigure";

function FigureDefs() {
  return (
    <defs>
      <radialGradient id="figurePrimaryGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#e11d48" stopOpacity=".74" />
        <stop offset="36%" stopColor="#e11d48" stopOpacity=".48" />
        <stop offset="72%" stopColor="#e11d48" stopOpacity=".16" />
        <stop offset="100%" stopColor="#e34b68" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="figureSecondaryGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#f59e0b" stopOpacity=".62" />
        <stop offset="38%" stopColor="#f59e0b" stopOpacity=".38" />
        <stop offset="74%" stopColor="#f59e0b" stopOpacity=".13" />
        <stop offset="100%" stopColor="#eca448" stopOpacity="0" />
      </radialGradient>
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
      {FIGURE.regions.map((r) => fills[r.id].worked ? (
        <g key={`${r.view}-${r.id}`} opacity={fills[r.id].opacity}>
          {r.markers.map((m, i) => <ellipse key={`${r.id}-${i}`} cx={m.x} cy={m.y} rx={m.rx * 1.12} ry={m.ry * 1.12} fill={fills[r.id].fill} />)}
        </g>
      ) : null)}
      {showLabels && FIGURE.labels.map((l) => <text key={l.text} x={l.x} y={l.y} fill={C.label} fontSize="12" textAnchor="middle" letterSpacing="2">{l.text}</text>)}
    </svg>
  );
}
