// "My lifts": a headline (are you getting stronger?), then every exercise you logged with a weight: what you lifted last, whether it is
// progressing / the same / down, and your best. Reads GET /api/lifts/summary
// (stored for every finished workout, whichever plan it came from). Tap an exercise for its chart and every day it was logged.
import { useEffect, useState } from "react";
import { apiFetch } from "../../config/api";
import { MODES, loadOf, loadText } from "../../utils/exerciseLoad";
import { getLocalDate } from "../../utils/date";
import { liftChart, overviewView, plateauTip, plateauTitle, progressSentence, verdictChip } from "../../utils/liftProgress";

const fmt = (d) => { const [y, m, day] = String(d).split("-").map(Number); return new Date(y, (m || 1) - 1, day || 1).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };

/** Estimated max of the last workouts as a line with dots; the best day is ringed. */
function LineChart({ chart }) {
  if (!chart) return null;
  const best = chart.points[chart.bestIndex], right = best.x > chart.width / 2;
  return (
    <div>
      <div className="lt-ct">{chart.title}</div>
      <svg className="lt-chart" viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" aria-label={chart.label}>
        {chart.gridY.map((y, i) => <line key={i} x1="0" y1={y} x2={chart.width} y2={y} className="lt-grid" />)}
        <polyline points={chart.polyline} className="lt-line" fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={best.x} cy={best.y} r="7" className="lt-ring" strokeWidth="2" />
        {chart.points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3.5" className="lt-dot" />)}
        <text x={right ? best.x - 8 : best.x + 8} y={Math.max(11, best.y - 10)} textAnchor={right ? "end" : "start"} className="lt-best">{chart.bestLabel}</text>
        <text x="2" y={chart.height - 3} className="lt-low">{chart.lowLabel}</text>
      </svg>
    </div>
  );
}

/** "Your strength ▲ +4% over the last 4 weeks", the counts, and a nudge when a lift has stood still for weeks. */
function Headline({ overview }) {
  const v = overviewView(overview);
  if (!v) return null;
  const p = overview.plateau;
  return (
    <>
      <div className="lt-head-card" role="group" aria-label={v.label}>
        <div className="lt-eyebrow">Your strength</div>
        <div className="lt-big-row"><span className={`lt-big ${v.tone}`}>{v.big}</span>{v.sub && <span className="lt-sub">{v.sub}</span>}</div>
        {v.tone !== "wait" && (
          <div className="lt-counts">
            <div className="lt-count up"><b>{overview.up}</b><span>Progressing</span></div>
            <div className="lt-count same"><b>{overview.same}</b><span>Same</span></div>
            <div className="lt-count down"><b>{overview.down}</b><span>Down</span></div>
          </div>
        )}
        <p className="lt-note">{v.note}</p>
      </div>
      {p && (
        <div className="lt-plateau" role="note">
          <b>{plateauTitle(p.name, p.weeks)}</b>
          <span>{plateauTip(p.mode, p.mode === "bw")}</span>
        </div>
      )}
    </>
  );
}

export default function LiftTracker() {
  const [state, setState] = useState({ status: "loading", list: [], overview: null });
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const r = await apiFetch(`/api/lifts/summary?days=365&date=${getLocalDate()}`);
        const j = await r.json().catch(() => ({}));
        if (!on) return;
        setState(r.ok ? { status: "ok", list: j.exercises || [], overview: j.overview || null } : { status: "error", list: [], overview: null });
      } catch { if (on) setState({ status: "error", list: [], overview: null }); }
    })();
    return () => { on = false; };
  }, []);
  const list = state.list.filter((x) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
    {state.status === "ok" && state.list.length > 0 && <Headline overview={state.overview} />}
    <section className="wp-card lt-card" aria-label="My lifts">
      <h3 className="wp-h">My lifts</h3>
      <p className="wp-muted wp-small">Every weight you log in a workout is saved with what it means (each dumbbell, total, body weight + extra, assist), so you can see it grow.</p>
      {state.status === "loading" && <p className="wp-muted">Loading…</p>}
      {state.status === "error" && <p className="wp-muted">Could not load your lifts. Check your connection and open this tab again.</p>}
      {state.status === "ok" && !state.list.length && <p className="wp-muted">Nothing yet. Finish a workout with a weight on a set and it shows up here.</p>}
      {state.list.length > 6 && <label className="pp-field"><span className="sr-only">Search my lifts</span><input type="search" value={q} placeholder="Search my lifts" onChange={(e) => setQ(e.target.value)} /></label>}
      <ul className="lt-list">
        {list.map((x) => {
          const load = loadOf({ name: x.name, cat: x.cat }, x.mode);
          const isOpen = open === x.id;
          const trend = x.change && x.change.kg !== 0 ? (x.mode === "assist" ? -x.change.kg : x.change.kg) : 0;
          const chip = verdictChip(x);
          const sentence = isOpen ? progressSentence(x, (kg) => loadText(load, kg)) : "";
          return (
            <li key={x.id} className={`lt-row${isOpen ? " open" : ""}`}>
              <button type="button" className="lt-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : x.id)}>
                <span className="lt-n"><b>{x.name}</b><small>{MODES[x.mode].label} · {x.sessions} day{x.sessions === 1 ? "" : "s"} · last {fmt(x.lastDate)}</small></span>
                <span className="lt-v"><b>{x.mode === "bw" && !x.last.topKg ? `${x.last.reps} reps` : loadText(load, x.last.topKg)}</b>{chip ? <span className={`lt-chip ${chip.tone}`} aria-label={chip.label}>{chip.text}</span> : trend ? <small className={trend > 0 ? "up" : "down"}>{trend > 0 ? "▲" : "▼"} {Math.abs(x.change.kg)} kg</small> : null}</span>
              </button>
              {isOpen && (
                <div className="lt-body">
                  <div className={`lt-chartbox ${x.progress ? x.progress.verdict : "unknown"}`}>
                    <LineChart chart={liftChart(x)} />
                    {sentence && <p className="lt-why">{sentence}</p>}
                  </div>
                  <p className="wp-small">Best: <b>{x.mode === "bw" && !x.best.topKg ? "body weight" : loadText(load, x.best.topKg)}</b> on {fmt(x.best.date)}{x.best.est1RM ? ` · est. max ${x.best.est1RM} kg` : ""}</p>
                  <table className="lt-table"><thead><tr><th>Day</th><th>Top set</th><th>Moved</th><th>Reps</th></tr></thead>
                    <tbody>{[...x.series].reverse().slice(0, 12).map((p, i) => <tr key={`${p.date}${i}`}><td>{fmt(p.date)}</td><td>{x.mode === "bw" && !p.topKg ? "BW" : loadText(load, p.topKg)}</td><td>{p.volumeKg} kg</td><td>{p.reps}</td></tr>)}</tbody></table>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
    </>
  );
}
