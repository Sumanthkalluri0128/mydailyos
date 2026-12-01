// Exercise page: the muscles you trained, as one body picture, for a day, a week or a month (with the period before for comparison).
// Everything you finished counts: exercises logged on this page, workouts from the Workout planner (smart, classic AND your own custom plans), and ones done on the phone.
import { useEffect, useMemo, useState } from "react";
import HistoryProgress from "../workout/HistoryProgress";
import useServerWorkouts from "../../utils/useServerWorkouts";
import { currentOwner } from "../../utils/cacheOwner";
import { getLocalDate } from "../../utils/date";
import { loadState, addDays, fromStr, mondayOf } from "../../utils/workoutStore";
import { mergeWorkouts, periodBounds, previousAnchor, within } from "../../utils/muscleProgress";
import "../workout/workoutplan.css";
import { usePersistedChoice } from "../../utils/persistedChoice";

const RANGES = [["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]];
const pretty = (s) => fromStr(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const norm = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Exercises logged on this page (activity-log rows with a name, e.g. "Squat", "Plank") as workouts the muscle rules can read. Rows whose exercise the workout list already has that day are left out, so nothing counts twice. */
function logsAsWorkouts(logs, known) {
  const out = [];
  for (const l of logs || []) {
    if (!l || !l.activityName || !l.date) continue;
    const day = String(l.date).slice(0, 10);
    if (known.has(`${day}|${norm(l.activityName)}`)) continue;
    const sets = (l.sets && l.sets.length ? l.sets : [{ reps: 1, weightKg: 0 }]).map((x) => ({ r: x.reps || 1, w: x.weightKg || 0, tk: x.weightKg || 0, done: true }));
    out.push({ id: `log-${l._id}`, date: day, title: l.activityName, minutes: Number(l.durationMinutes) || 0, kcal: Number(l.caloriesBurned) || 0, startedAt: 0, exercises: [{ id: norm(l.activityName).replace(/ /g, "-"), name: l.activityName, sets }] });
  }
  return out;
}

export default function ExerciseMuscles({ logs = [], refreshKey = 0 }) {
  const owner = useMemo(() => currentOwner(), []);
  const today = getLocalDate();
  const server = useServerWorkouts(owner, today);
  const [range, setRange] = usePersistedChoice("exmuscles-range", "day", ["day", "week", "month"]);
  const [anchor, setAnchor] = useState(today);
  const [local, setLocal] = useState(() => loadState(owner).sessions || []);
  // a workout was just finished or an exercise just logged: read this browser's workouts again and ask the server for its newest list
  useEffect(() => { setLocal(loadState(owner).sessions || []); server.reload && server.reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [refreshKey, logs.length]);

  const all = useMemo(() => {
    const base = mergeWorkouts(local, server.list);
    const known = new Set();
    for (const w of base) for (const e of w.exercises || []) known.add(`${w.date}|${norm(e.name)}`);
    return mergeWorkouts([...base, ...logsAsWorkouts(logs, known)], []);
  }, [local, server.list, logs]);

  const list = useMemo(() => within(all, periodBounds(range, anchor)), [all, range, anchor]);
  const prev = useMemo(() => within(all, periodBounds(range, previousAnchor(range, anchor))), [all, range, anchor]);

  const step = (n) => setAnchor((a) => {
    if (range === "day") return addDays(a, n);
    if (range === "week") return addDays(a, 7 * n);
    const d = fromStr(a); d.setMonth(d.getMonth() + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const atEnd = range === "day" ? anchor >= today : range === "week" ? mondayOf(anchor) >= mondayOf(today) : anchor.slice(0, 7) >= today.slice(0, 7);
  const label = range === "day" ? (anchor === today ? "Today" : pretty(anchor))
    : range === "week" ? (mondayOf(anchor) === mondayOf(today) ? "This week" : `${pretty(mondayOf(anchor))} – ${pretty(addDays(mondayOf(anchor), 6))}`)
    : fromStr(anchor).toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="large-card exercise-muscles">
      <div className="section-header"><div><h2>Muscles you trained</h2><p>Every exercise you finished, from the logger, the workout planner and your own plans.</p></div></div>
      <div className="wp-seg wide" role="tablist" aria-label="Range">
        {RANGES.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={range === id} className={range === id ? "on" : ""} onClick={() => { setRange(id); setAnchor(today); }}>{l}</button>)}
      </div>
      <div className="wp-range">
        <button type="button" className="wp-icon-btn" onClick={() => step(-1)} aria-label="Previous">‹</button>
        <b>{label}</b>
        <button type="button" className="wp-icon-btn" onClick={() => step(1)} disabled={atEnd} aria-label="Next">›</button>
      </div>
      <HistoryProgress list={list} prev={prev} everything={all} today={today} range={range} />
    </div>
  );
}
