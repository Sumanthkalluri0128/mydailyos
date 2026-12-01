// A restrained focus heat-map over the shaded male anatomy base.
// Small radial glows avoid the clumsy, oversized overlay regions from the previous version.
import { useMemo } from "react";
import { FIGURE, FIGURE_COLORS as C, figureFills } from "../../utils/bodyFigure";

function FigureDefs() {
  return (
    <defs>
      <radialGradient id="figurePrimaryGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ed4768" stopOpacity=".58" />
        <stop offset="42%" stopColor="#e34b68" stopOpacity=".32" />
        <stop offset="76%" stopColor="#e34b68" stopOpacity=".10" />
        <stop offset="100%" stopColor="#e34b68" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="figureSecondaryGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#f4ae52" stopOpacity=".44" />
        <stop offset="45%" stopColor="#eca448" stopOpacity=".24" />
        <stop offset="78%" stopColor="#eca448" stopOpacity=".07" />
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
          {r.markers.map((m, i) => <ellipse key={`${r.id}-${i}`} cx={m.x} cy={m.y} rx={m.rx} ry={m.ry} fill={fills[r.id].fill} />)}
        </g>
      ) : null)}
      {showLabels && FIGURE.labels.map((l) => <text key={l.text} x={l.x} y={l.y} fill={C.label} fontSize="12" textAnchor="middle" letterSpacing="2">{l.text}</text>)}
    </svg>
  );
}
