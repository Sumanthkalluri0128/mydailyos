// History: the single muscle picture for the period, how it compares with the period before, and the last 8 weeks as bars.
import { useMemo } from "react";
import BodyFigure from "./BodyFigure";
import { MUSCLE_LEGEND } from "../../utils/muscleMap";
import { compare, muscleReport, weekBars } from "../../utils/muscleProgress";

const fmtDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
function Delta({ x, unit = "", compareWord }) {
  if (!x || x.pct === null) return <small className="hp-delta flat">{x && x.now > 0 ? "First one to compare" : ""}</small>;
  if (x.diff === 0) return <small className="hp-delta flat">Same as {compareWord}</small>;
  return <small className={`hp-delta ${x.diff > 0 ? "up" : "down"}`}>{x.diff > 0 ? "▲" : "▼"} {Math.abs(x.diff).toLocaleString()}{unit} ({x.pct > 0 ? "+" : ""}{x.pct}%) vs {compareWord}</small>;
}

export default function HistoryProgress({ list, prev, everything, today, range }) {
  const rep = useMemo(() => muscleReport(list), [list]);
  const cmp = useMemo(() => (range === "all" ? null : compare(list, prev)), [list, prev, range]);
  const bars = useMemo(() => weekBars(everything, today, 8), [everything, today]);
  const word = range === "day" ? "yesterday" : range === "month" ? "last month" : "last week";
  const maxV = Math.max(1, ...bars.map((b) => b.volume)), maxW = Math.max(1, ...bars.map((b) => b.workouts));
  const has = list.length > 0;
  return (
    <div className="hp">
      {cmp && has && (
        <div className="hp-cmp" aria-label={`Compared with ${word}`}>
          <div><b>{cmp.workouts.now}</b> workouts<Delta x={cmp.workouts} compareWord={word} /></div>
          <div><b>{cmp.sets.now}</b> sets<Delta x={cmp.sets} compareWord={word} /></div>
          <div><b>{cmp.volume.now.toLocaleString()}</b> kg lifted<Delta x={cmp.volume} unit=" kg" compareWord={word} /></div>
        </div>
      )}
      <section className="wp-card hp-muscles" aria-label="Muscles trained">
        <h3 className="wp-h">Muscles you trained</h3>
        {rep.sets === 0 ? <p className="wp-muted">{has ? "No muscle work recorded in this period." : "Nothing trained in this period yet."}</p> : (
          <div className="hp-muscle-overview">
            <div className="hp-figure-panel">
              <BodyFigure className="hp-figure-main" levels={rep.levels} label={`Muscles trained: ${rep.line}`} />
            </div>
            <div className="hp-muscle-details">
              <div className="hp-legend" aria-hidden="true">
                {MUSCLE_LEGEND.map(([k, t, col]) => <span key={k}><i style={{ background: col }} />{t}</span>)}
                <span><i style={{ background: "#818b9a" }} />Not worked</span>
              </div>
              <p className="hp-muscle-caption">Primary muscle focus <small>· bars show main-target sets</small></p>
              <ul className="hp-groups">
                {rep.top.map((g) => (
                  <li key={g.group}>
                    <span className="hp-gn"><b>{g.label}</b><small>{g.sets} sets · {g.days} day{g.days === 1 ? "" : "s"}</small></span>
                    <span className="hp-bar" aria-hidden="true"><i style={{ width: `${Math.max(6, Math.round(g.share * 100))}%` }} /></span>
                  </li>
                ))}
              </ul>
              {rep.secondaryOnly.length > 0 && <p className="wp-muted wp-small hp-secondary-note"><i className="hp-status-dot secondary" />Secondary involvement: {rep.secondaryOnly.join(", ")}.</p>}
              {rep.untrained.length > 0 && <p className="wp-muted wp-small hp-untrained"><i className="hp-status-dot idle" />Not worked in this period: {rep.untrained.join(", ")}.</p>}
            </div>
          </div>
        )}
      </section>
      <section className="wp-card hp-weeks" aria-label="Last 8 weeks">
        <h3 className="wp-h">Last 8 weeks</h3>
        <div className="hp-bars" role="img" aria-label={`Workouts and kg lifted per week: ${bars.map((b) => `${fmtDay(b.monday)} ${b.workouts} workouts ${b.volume} kg`).join("; ")}`}>
          {bars.map((b, i) => (
            <div key={b.monday} className={i === bars.length - 1 ? "now" : ""}>
              <span className="hp-col" title={`${b.workouts} workouts · ${b.volume.toLocaleString()} kg`}><i style={{ height: `${b.volume ? Math.max(6, Math.round((b.volume / maxV) * 100)) : 0}%` }} /></span>
              <b>{b.workouts}</b>
              <small>{fmtDay(b.monday)}</small>
            </div>
          ))}
        </div>
        <p className="wp-muted wp-small">Bar height = kg lifted that week. The number is workouts ({maxW} at most in this window).</p>
      </section>
    </div>
  );
}
