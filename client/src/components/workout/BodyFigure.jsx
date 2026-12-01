// Shared, data-driven anatomy figure. Muscle contours are filled directly (not blurred)
// so the highlight follows the anatomy while the grayscale muscle texture stays visible.
import { useMemo } from "react";
import { FIGURE, FIGURE_COLORS as C, figureFills } from "../../utils/bodyFigure";

export default function BodyFigure({ levels, label = "Muscles trained", className = "", width, showLabels = true }) {
  const fills = useMemo(() => figureFills(levels), [levels]);
  const style = width ? { width: `${width}px` } : undefined;
  return (
    <svg
      className={`hp-figure muscle-body-figure ${className}`}
      style={style}
      viewBox={FIGURE.viewBox}
      role="img"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
    >
      <g transform={`translate(0 ${FIGURE.topInset})`}>
        <defs><clipPath id="hp-body-clip"><path d={FIGURE.silhouette} /></clipPath></defs>
        <image href="/muscle-body-base.webp" x="0" y="0" width={FIGURE.width} height={FIGURE.sourceHeight} preserveAspectRatio="xMidYMid meet" />
        <g clipPath="url(#hp-body-clip)">
        {FIGURE.regions.map((region) => {
        const fill = fills[region.id];
        if (fill.fill === "none") return null;
        return (
          <g
            key={region.id}
            fill={fill.fill}
            fillOpacity={fill.fillOpacity}
            stroke={fill.stroke}
            strokeOpacity={fill.strokeOpacity}
            strokeWidth={fill.strokeWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            {region.shapes.map((shape, index) => (
              <path key={`${region.id}-${index}`} d={shape.d} transform={shape.transform} />
            ))}
          </g>
        );
      })}
        </g>
        {showLabels && FIGURE.labels.map((item) => (
          <text key={item.text} x={item.x} y={item.y} fill={C.label} fontSize="20" textAnchor="middle" letterSpacing="3">{item.text}</text>
        ))}
      </g>
    </svg>
  );
}
