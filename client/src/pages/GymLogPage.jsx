// Gym log (web): log exercises (sets x reps x weight), body weight and tape measurements, set a body goal and watch progress.
// The log is stored in this browser (utils/gymStore.js). Only each exercise (name, sets, minutes, estimated kcal) is also sent, by utils/gymSyncRunner.js, so Exercise and Home count the calories; other data leaves only through the
// Export tab, which downloads CSV / JSON files to your computer. Same maths as the phone app (utils/gymMath.js).
import Training from "../components/Training";
import { useFlag } from "../utils/flagStore";
import { CHOICES_FLAG } from "../utils/workoutChoice";
import { useEffect, useState } from "react";
import "./gymlog.css";
import ExerciseLogger from "../components/exercise/ExerciseLogger";
import { getLocalDate } from "../utils/date";
import { apiFetch } from "../config/api";
import { notify } from "../utils/notify";
import { confirmAction } from "../utils/confirm";
import * as G from "../utils/gymMath";
import { backupJson, bodyCsv, parseBackup, workoutsCsv } from "../utils/gymExport";
import { useRecordSyncStatus, setRecordSync, syncRecordsNow, syncNoticePending, dismissSyncNotice } from "../utils/gymRecordRunner";
import { clearGym, gymId, removeBody, removeEntry, replaceGym, saveBody, saveEntry, saveGoal, saveProfile, useGymStore } from "../utils/gymStore";
import { downloadText, gymFileName, gymMime } from "../utils/gymDownload";
import { usePersistedChoice } from "../utils/persistedChoice";
import { useTapeEntry, TapeFields } from "../components/TapeEntry";
import { FORM_TYPES, bodyFatFrom } from "../utils/bodyTape.js";
import { useMainTape } from "../utils/mainTape";

const KG_PER_LB = 0.45359237;
const toDisp = (kg, unit) => (unit === "lb" ? Math.round((kg / KG_PER_LB) * 10) / 10 : Math.round(kg * 10) / 10);
const fmtW = (kg, unit) => (kg === null || kg === undefined || !Number.isFinite(kg) ? "--" : `${toDisp(kg, unit)} ${unit}`);
const parseW = (text, unit) => { const n = G.parseNum(text, 0.1, 2000); return n === null ? null : Math.round((unit === "lb" ? n * KG_PER_LB : n) * 100) / 100; };
const inputStr = (kg, unit) => (kg > 0 ? String(Math.round(toDisp(kg, unit) * 100) / 100) : "");
const prettyDate = (d) => { const [y, m, day] = d.split("-").map(Number); return new Date(y, m - 1, day).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }); };

function Card({ title, sub, right, children }) {
  return (
    <section className="gl-card">
      {title && <div className="gl-card-head"><h3>{title}</h3>{right}</div>}
      {sub && <p className="gl-muted gl-sub">{sub}</p>}
      {children}
    </section>
  );
}
const Btn = ({ children, onClick, kind = "soft", disabled, label }) => (
  <button type="button" className={`gl-btn gl-${kind}`} onClick={onClick} disabled={disabled} aria-label={label}>{children}</button>
);
const Chip = ({ active, onClick, children }) => <button type="button" className={`gl-chip ${active ? "is-on" : ""}`} aria-pressed={!!active} onClick={onClick}>{children}</button>;
function Field({ label, value, onChange, placeholder, inputMode = "decimal", type = "text" }) {
  return (
    <label className="gl-field"><span>{label}</span>
      <input type={type} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}
const Stat = ({ l, v, sub }) => <div className="gl-stat"><span className="gl-muted">{l}</span><b>{v}</b>{sub && <span className="gl-muted">{sub}</span>}</div>;
const Bar = ({ pct, done }) => <div className="gl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: done ? "var(--success)" : undefined }} /></div>;

function DateBar({ date, onChange }) {
  const t = getLocalDate();
  return (
    <div className="gl-datebar">
      <Btn label="Previous day" onClick={() => onChange(G.shiftDate(date, -1))}>‹</Btn>
      <button type="button" className="gl-datelabel" onClick={() => onChange(t)} aria-label="Jump to today">
        <b>{date === t ? "Today" : prettyDate(date)}</b>{date !== t && <small>Click for today</small>}
      </button>
      <Btn label="Next day" disabled={date >= t} onClick={() => onChange(G.shiftDate(date, 1))}>›</Btn>
    </div>
  );
}

/** Line chart: dots for readings, optional smoothed line, optional dashed goal line. Pure SVG; scales to the card width. */
function LineChart({ raw, trend, goal, fmt = (n) => String(Math.round(n * 10) / 10), color = "var(--primary)" }) {
  if (!raw.length) return null;
  const W = 640, H = 220, padL = 46, padR = 12, padT = 12, padB = 26;
  const xs = raw.map((p) => G.dayNum(p.date)), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const vals = [...raw.map((p) => p.value), ...(trend || []).map((p) => p.value), ...(goal ? [goal] : [])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo || Math.max(1, hi * 0.05)) * 0.12; lo -= pad; hi += pad;
  const X = (d) => padL + (x1 === x0 ? (W - padL - padR) / 2 : ((G.dayNum(d) - x0) / (x1 - x0)) * (W - padL - padR));
  const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const line = (pts) => pts.map((p) => `${X(p.date)},${Y(p.value)}`).join(" ");
  return (
    <svg className="gl-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Chart of ${raw.length} readings, latest ${fmt(raw[raw.length - 1].value)}`}>
      {[lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1].map((g, i) => (
        <g key={i}><line x1={padL} x2={W - padR} y1={Y(g)} y2={Y(g)} stroke="var(--border)" /><text x={padL - 6} y={Y(g) + 4} fontSize="11" fill="var(--text-muted)" textAnchor="end">{fmt(g)}</text></g>
      ))}
      {!!goal && <line x1={padL} x2={W - padR} y1={Y(goal)} y2={Y(goal)} stroke="var(--success)" strokeWidth="2" strokeDasharray="6 5" />}
      {trend && trend.length > 1 && <polyline points={line(trend)} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />}
      {!trend && raw.length > 1 && <polyline points={line(raw)} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />}
      {raw.map((p, i) => <circle key={i} cx={X(p.date)} cy={Y(p.value)} r={trend ? 3 : 4} fill={trend ? "var(--text-muted)" : color} opacity={trend ? 0.55 : 1} />)}
      <text x={padL} y={H - 6} fontSize="11" fill="var(--text-muted)">{prettyDate(raw[0].date)}</text>
      <text x={W - padR} y={H - 6} fontSize="11" fill="var(--text-muted)" textAnchor="end">{prettyDate(raw[raw.length - 1].date)}</text>
    </svg>
  );
}

// ------------------------------------------------------------------------------------------------ page
export default function GymLogPage({ onBack, onOpenWeight }) {
  const choices = useFlag(CHOICES_FLAG, false); // "Gym log" is "Log", with the extra sessions
  const [tab, setTab] = usePersistedChoice("gymlog-tab", "log", ["log", "body", "progress", "export", "extra"]);
  const TABS = [["log", "🏋️ Log"], ["body", "📏 Body"], ["progress", "📈 Progress"], ["export", "⬇️ Export"], ...(choices ? [["extra", "✨ Extra session"]] : [])];
  const shownTab = TABS.some(([k]) => k === tab) ? tab : "log";
  return (
    <div className="gl-page">
      {onBack && <button type="button" className="gl-back" onClick={onBack}>‹ Back</button>}
      <h2 className="gl-title">{choices ? "Log" : "Gym log"}</h2>
      <p className="gl-muted gl-private">🔒 Goals stay in this browser unless you turn on sync (Export tab). Body measurements are saved to your account, the same ones as on the Health page. Each exercise you log (name, sets, minutes, calories) is also sent so Exercise and Home can count it.</p>
      <div className="gl-tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={shownTab === k} className={`gl-tab ${shownTab === k ? "is-on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {shownTab === "log" ? <LogTab /> : shownTab === "body" ? <BodyTab onOpenWeight={onOpenWeight} /> : shownTab === "progress" ? <ProgressTab /> : shownTab === "extra" ? <Training /> : <ExportTab />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ LOG
// The logger is its own component (components/exercise/ExerciseLogger.jsx): the Exercise page uses the same one.
export function LogTab() { return <ExerciseLogger />; }

// ------------------------------------------------------------------------------------------------ BODY
function BodyTab({ onOpenWeight }) {
  const { body, profile } = useGymStore();
  const unit = profile.unit;
  const [date, setDate] = useState(getLocalDate());
  const [note, setNote] = useState("");
  const [height, setHeight] = useState(profile.heightCm ? String(profile.heightCm) : "");
  // Tape measurements and body fat live in the shared body store (the same one the Health page and the Body plan use): one entry helper for all of them.
  const entry = useTapeEntry({ date, types: FORM_TYPES, withBodyFat: true });
  const tape = useMainTape();
  const dayAll = body.find((b) => b.date === date);
  const dayRec = dayAll && !dayAll.fromMain ? dayAll : undefined;   // a day that only has a main-page weight or shared measurements is not a gym-log record
  const dayKg = dayAll ? dayAll.weightKg : undefined;
  const hasDay = Object.keys(entry.saved).length > 0;
  useEffect(() => { setNote(dayRec?.note || ""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [date, dayRec?.id, dayRec?.note]);
  const save = async () => {
    const noteChanged = note.trim() && note.trim() !== (dayRec?.note || "");
    if (!entry.hasChange && !noteChanged) return notify("Fill in at least one number.", "error");
    if (entry.hasChange) {
      const r = await entry.save();
      if (!r.ok) return notify(r.message, "error");
      if (r.queued) notify("Saved on this device. It will sync when you are online.", "success");
    }
    if (noteChanged && !saveBody({ date, sites: {}, note: note.trim() })) return notify("Your browser would not save the note. Download a backup.", "error");
    notify("Saved. See the trend in Progress.", "success");
  };
  const del = async (b) => { if (await confirmAction(prettyDate(b.date), { title: "Delete this entry?", text: "Removes the note and anything not yet moved to your account. Measurements saved to your account stay: delete those on the Health page.", confirmText: "Delete" })) removeBody(b.id); };
  const wPts = G.seriesOf(body, "weightKg"), latestW = wPts.length ? wPts[wPts.length - 1].value : undefined;
  const lw = G.latestOf(body, "waist")?.value, ln = G.latestOf(body, "neck")?.value, lh = G.latestOf(body, "hips")?.value;
  // ONE body-fat answer, the same rule the Body plan uses (utils/bodyTape.js bodyFatFrom): the logged value, unless the tape estimate rests on newer readings
  const bfNow = bodyFatFrom({ sex: profile.sex, heightCm: profile.heightCm, latest: tape.view.latest });
  const bmiV = G.bmi(latestW, profile.heightCm), lean = G.leanMassKg(latestW, bfNow?.pct), wc = G.changeOf(wPts);
  const sorted = [...body].sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
  return (
    <>
      <DateBar date={date} onChange={setDate} />
      <Card title="Measurements" sub={`Fill in only what you measured. Tape measurements in cm. Saved to your account, so they also show on the Health page and in your Body plan.${hasDay ? " Editing this day’s entry." : ""}`}>
        <div className="gl-grid2">
          <div className="gl-field"><span className="gl-label">Body weight</span><p className="gl-muted" style={{ margin: 0 }}><b>{dayKg ? fmtW(dayKg, unit) : latestW ? `${fmtW(latestW, unit)} (latest)` : "Not logged yet"}</b> · comes from your Weight page (Home).{onOpenWeight ? <> <button type="button" className="gl-link" onClick={onOpenWeight}>Log weight</button></> : null}</p></div>
          <TapeFields entry={entry} variant="gl" only={["bodyFat"]} display="contents" />
        </div>
        <h4 className="gl-h4">Tape measurements (cm)</h4>
        <TapeFields entry={entry} variant="gl" only={FORM_TYPES} />
        <Field label="Note (optional)" value={note} onChange={setNote} placeholder="Morning, fasted…" inputMode="text" />
        <Btn kind="primary" onClick={save} disabled={entry.busy}>{hasDay ? "Update this day" : "Save measurements"}</Btn>
      </Card>
      <Card title="About you" sub="Used for BMI and the body-fat estimate. Stays in this browser unless you turn on sync (Export tab).">
        <span className="gl-label">Weight unit</span>
        <div className="gl-chips"><Chip active={unit === "kg"} onClick={() => saveProfile({ unit: "kg" })}>Kilograms (kg)</Chip><Chip active={unit === "lb"} onClick={() => saveProfile({ unit: "lb" })}>Pounds (lb)</Chip></div>
        <span className="gl-label">Sex (for the body-fat estimate)</span>
        <div className="gl-chips"><Chip active={profile.sex === "male"} onClick={() => saveProfile({ sex: "male" })}>Male</Chip><Chip active={profile.sex === "female"} onClick={() => saveProfile({ sex: "female" })}>Female</Chip></div>
        <Field label="Height (cm)" value={height} onChange={setHeight} placeholder="170" />
        <Btn onClick={() => { const h = G.parseNum(height, 80, 250); if (h) saveProfile({ heightCm: h }); else if (!height.trim()) saveProfile({ heightCm: undefined }); }}>Save height</Btn>
      </Card>
      {body.length > 0 && (
        <Card title="Where you are now" sub="From your latest readings.">
          <div className="gl-stats">
            {latestW !== undefined && <Stat l="Body weight" v={fmtW(latestW, unit)} sub={wc.sinceStart !== null ? `${wc.sinceStart > 0 ? "+" : ""}${toDisp(wc.sinceStart, unit)} ${unit} since first entry` : undefined} />}
            {bmiV !== null && <Stat l="BMI" v={String(bmiV)} sub="Rough guide only" />}
            {bfNow ? <Stat l={bfNow.source === "logged" ? "Body fat (logged)" : "Body fat (tape estimate)"} v={`${bfNow.pct}%`} sub={bfNow.source === "tape" ? "US Navy method" : undefined} /> : null}
            {lean !== null && <Stat l="Lean mass" v={fmtW(lean, unit)} />}
            {G.waistToHeight(lw, profile.heightCm) !== null && <Stat l="Waist ÷ height" v={String(G.waistToHeight(lw, profile.heightCm))} sub="Under 0.5 is a good aim" />}
            {G.waistToHip(lw, lh) !== null && <Stat l="Waist ÷ hips" v={String(G.waistToHip(lw, lh))} />}
          </div>
          {G.SITES.filter((s) => G.seriesOf(body, s.key).length).map((s) => { const pts = G.seriesOf(body, s.key), ch = G.changeOf(pts); return (
            <div className="gl-li" key={s.key}><b>{s.label}</b><span><b>{pts[pts.length - 1].value} cm</b>{ch.sinceStart ? <span className="gl-muted"> {ch.sinceStart > 0 ? "▲" : "▼"} {Math.abs(ch.sinceStart)} total</span> : null}</span></div>
          ); })}
        </Card>
      )}
      {sorted.length > 0 && (
        <Card title="History">
          {sorted.slice(0, 40).map((b) => (
            <div className="gl-li" key={b.id}>
              <button type="button" className="gl-li-main" onClick={() => setDate(b.date)}><b>{prettyDate(b.date)}</b><span className="gl-muted">{[b.weightKg ? fmtW(b.weightKg, unit) : "", b.bodyFat ? `${b.bodyFat}% fat` : "", Object.keys(b.sites).length ? `${Object.keys(b.sites).length} tape` : ""].filter(Boolean).join(" · ")}</span></button>
              {!b.fromMain && <Btn kind="danger" label={`Delete ${prettyDate(b.date)}`} onClick={() => del(b)}>🗑</Btn>}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ PROGRESS
function ProgressTab() {
  const { entries, body, goal: saved, profile } = useGymStore();
  const [sharedKg, setSharedKg] = useState(null);
  useEffect(() => { apiFetch("/api/profile").then((r) => (r.ok ? r.json() : null)).then((j) => setSharedKg(j?.profile?.goals?.targetWeightKg || null)).catch(() => {}); }, []);
  const goal = G.withSharedWeight(saved, sharedKg);
  const unit = profile.unit, t = getLocalDate();
  const [metric, setMetric] = useState("weightKg");
  const [range, setRange] = useState(90);
  const [exId, setExId] = useState("");
  const [editing, setEditing] = useState(false);
  const [gw, setGw] = useState(""); const [gf, setGf] = useState(""); const [gd, setGd] = useState(""); const [gs, setGs] = useState({});
  const startEdit = () => {
    setGw(goal?.weightKg ? String(Math.round(toDisp(goal.weightKg, unit) * 100) / 100) : ""); setGf(goal?.bodyFat ? String(goal.bodyFat) : ""); setGd(goal?.targetDate || "");
    const v = {}; for (const s of G.SITES) if (goal?.sites[s.key]) v[s.key] = String(goal.sites[s.key]); setGs(v); setEditing(true);
  };
  const saveG = async () => {
    const sites = {}; for (const s of G.SITES) { const n = G.parseNum(gs[s.key], 5, 300); if (n) sites[s.key] = n; }
    const weightKg = gw.trim() ? parseW(gw, unit) : null, bodyFat = gf.trim() ? G.parseNum(gf, 2, 70) : null;
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(gd.trim()) && G.dayNum(gd.trim()) > G.dayNum(t);
    // The goal weight is saved to the profile, and only when the field was edited, so a unit round-trip never rewrites it.
    if (gw.trim() !== (goal?.weightKg ? String(Math.round(toDisp(goal.weightKg, unit) * 100) / 100) : "")) {
      if (gw.trim() && !weightKg) return notify("Check your target weight: enter it as a number.", "error");
      try {
        const r = await apiFetch("/api/profile", { method: "PATCH", body: JSON.stringify({ goals: { targetWeightKg: weightKg || null } }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message || "Try again.");
        setSharedKg(weightKg || null);
      } catch (e) { return notify(`Could not save your goal weight. ${e.message}`, "error"); }
    }
    saveGoal({ startDate: saved?.startDate || t, targetDate: validDate ? gd.trim() : undefined, bodyFat: bodyFat || undefined, sites });
    setEditing(false); notify("Goal saved. Progress is measured from your first reading on or after the start date.", "success");
  };
  const ALL = ["weightKg", "bodyFat", ...G.SITES.map((s) => s.key)];
  const targetOf = (k) => (!goal ? undefined : k === "weightKg" ? goal.weightKg : k === "bodyFat" ? goal.bodyFat : goal.sites[k]);
  const progress = ALL.filter((k) => targetOf(k)).map((k) => G.goalProgress(body, k, targetOf(k), goal, t)).filter(Boolean);
  const fmtM = (k, v) => (k === "weightKg" ? fmtW(v, unit) : k === "bodyFat" ? `${G.round1(v)}%` : `${G.round1(v)} cm`);
  const dispRate = (k, r) => (k === "weightKg" ? `${toDisp(Math.abs(r), unit)} ${unit}` : k === "bodyFat" ? `${Math.abs(r)}%` : `${Math.abs(r)} cm`);

  const metrics = ALL.filter((k) => G.seriesOf(body, k).length);
  const m = metrics.includes(metric) ? metric : metrics[0];
  const cutoff = range ? G.shiftDate(t, -range) : "0000-00-00";
  const raw = m ? G.seriesOf(body, m).filter((p) => p.date >= cutoff) : [];
  const conv = (v) => (m === "weightKg" ? toDisp(v, unit) : v);
  const rawD = raw.map((p) => ({ ...p, value: conv(p.value) }));
  const trendD = raw.length > 2 ? G.trendOf(raw).map((p) => ({ ...p, value: conv(p.value) })) : undefined;
  const mGoal = m ? targetOf(m) : undefined;

  const bwOf = G.bodyKgFn(body); // a blank weight = body weight on that day, so past entries recalculate too
  const week = G.weekStart(t), thisWeek = G.rangeStats(entries, week, G.shiftDate(week, 6), bwOf), lastWeek = G.rangeStats(entries, G.shiftDate(week, -7), G.shiftDate(week, -1), bwOf);
  const kcalWeek = G.kcalIn(entries, body, week, G.shiftDate(week, 6)), kcalLast = G.kcalIn(entries, body, G.shiftDate(week, -7), G.shiftDate(week, -1));
  const weeks = G.weeklyDays(entries, t, 8, bwOf), maxDays = Math.max(1, ...weeks.map((x) => x.days)), streak = G.loggingStreak(entries, t);
  const used = G.exercisesUsed(entries), exSel = exId && used.find((u) => u.exId === exId) ? exId : used[0]?.exId;
  const ser = exSel ? G.exerciseSeries(entries, exSel, bwOf) : [], exInfo = used.find((u) => u.exId === exSel), exTimed = exInfo ? G.isTimed(exInfo.unit) : false, weighted = ser.some((p) => p.topKg > 0);
  const exPts = ser.map((p) => ({ date: p.date, value: exTimed ? p.topReps : weighted ? toDisp(p.e1rm || p.topKg, unit) : p.topReps }));
  const bestE = Math.max(0, ...ser.map((p) => p.e1rm)), bestKg = Math.max(0, ...ser.map((p) => p.topKg)), bestReps = Math.max(0, ...ser.map((p) => p.topReps)), totalVol = ser.reduce((n, p) => n + p.volumeKg, 0);
  return (
    <>
      <Card title="Your body goal" sub="Set where you want to get to. Progress is worked out here, in your browser." right={!editing ? <Btn onClick={startEdit}>{goal ? "Edit" : "Set goal"}</Btn> : null}>
        {editing ? (
          <>
            <div className="gl-grid2"><Field label={`Target weight (${unit})`} value={gw} onChange={setGw} placeholder={unit} /><Field label="Target body fat %" value={gf} onChange={setGf} placeholder="%" /></div>
            <Field label="Target date (optional)" type="date" inputMode="text" value={gd} onChange={setGd} />
            <h4 className="gl-h4">Target measurements (cm, optional)</h4>
            <div className="gl-grid2">{G.SITES.map((s) => <Field key={s.key} label={s.label} value={gs[s.key] || ""} onChange={(v) => setGs((o) => ({ ...o, [s.key]: v }))} placeholder="cm" />)}</div>
            <div className="gl-row"><Btn kind="primary" onClick={saveG}>Save goal</Btn><Btn onClick={() => setEditing(false)}>Cancel</Btn>{saved && <Btn kind="danger" onClick={() => { saveGoal(null); setEditing(false); }}>Remove gym goal</Btn>}</div>
          </>
        ) : !goal || !progress.length && !ALL.some((k) => targetOf(k)) ? (
          <p className="gl-muted">No goal yet. Click “Set goal” to add a target weight, body fat or measurements, then log your weight on the Weight page and your measurements in the Body tab.</p>
        ) : (
          <>
            <p className="gl-muted">{goal.startDate ? `Started ${prettyDate(goal.startDate)}` : "Counted from your first reading"}{goal.targetDate ? ` · aiming for ${prettyDate(goal.targetDate)}` : ""} · Goal weight is shared with your Profile{!progress.length ? " · log your weight on the Weight page to see progress" : ""}</p>
            {progress.map((p) => (
              <div className="gl-goal" key={p.key}>
                <div className="gl-between"><b>{G.METRIC_LABEL[p.key]}</b><b style={{ color: p.reached ? "var(--success)" : undefined }}>{p.reached ? "Goal reached 🎉" : `${p.pct}%`}</b></div>
                <Bar pct={p.pct} done={p.reached} />
                <p className="gl-muted">{fmtM(p.key, p.start)} → now {fmtM(p.key, p.current)} → goal {fmtM(p.key, p.target)}</p>
                {!p.reached && <p className="gl-muted">{fmtM(p.key, Math.abs(p.remaining))} to go{p.ratePerWeek !== null ? ` · moving ${p.ratePerWeek === 0 ? "nowhere" : `${p.ratePerWeek < 0 ? "down" : "up"} ${dispRate(p.key, p.ratePerWeek)}/week`}` : " · log a few more readings over a week or more for a pace"}</p>}
                {!p.reached && p.etaDate && <p className="gl-strong">At this pace: around {prettyDate(p.etaDate)} (about {Math.max(1, Math.round(p.etaWeeks || 0))} weeks)</p>}
                {p.onTrack !== null && !p.reached && <p className={p.onTrack ? "gl-good" : "gl-warn"}>{p.onTrack ? "On track for your date" : `To hit your date you need about ${dispRate(p.key, p.neededPerWeek || 0)}/week`}</p>}
              </div>
            ))}
          </>
        )}
      </Card>
      <Card title="Body trend" sub={rawD.length ? "Dots are readings; the line smooths out day-to-day swings. Dashed green = goal." : "Log your weight on the Weight page, or measurements in the Body tab, to see a chart."}>
        {metrics.length > 0 && (
          <>
            <div className="gl-chips">{metrics.map((k) => <Chip key={k} active={m === k} onClick={() => setMetric(k)}>{G.METRIC_LABEL[k]}</Chip>)}</div>
            <div className="gl-chips">{[[30, "30 days"], [90, "90 days"], [0, "All"]].map(([r, l]) => <Chip key={r} active={range === r} onClick={() => setRange(r)}>{l}</Chip>)}</div>
            {rawD.length ? <LineChart raw={rawD} trend={trendD} goal={mGoal ? conv(mGoal) : undefined} /> : <p className="gl-muted">No readings in this period.</p>}
          </>
        )}
      </Card>
      <Card title="Training" sub="From your gym log.">
        <div className="gl-stats">
          <Stat l="This week" v={`${thisWeek.days} day${thisWeek.days === 1 ? "" : "s"}`} sub={`${thisWeek.sets} sets · last week ${lastWeek.days}`} />
          <Stat l="Volume this week" v={fmtW(thisWeek.volumeKg, unit)} sub={lastWeek.volumeKg ? `last week ${fmtW(lastWeek.volumeKg, unit)}` : undefined} />
          <Stat l="Calories burned this week" v={`≈ ${kcalWeek} kcal`} sub={`last week ≈ ${kcalLast}${G.bodyKgOn(body, t) ? "" : " · at 70 kg"}`} />
          <Stat l="Logging streak" v={`${streak} day${streak === 1 ? "" : "s"}`} />
          <Stat l="Total logged" v={`${new Set(entries.map((e) => e.date)).size} workouts`} sub={`${entries.length} exercises`} />
        </div>
        <span className="gl-label">Training days per week</span>
        <div className="gl-weeks">{weeks.map((x, i) => <div key={x.start} className="gl-week" title={`Week of ${prettyDate(x.start)}: ${x.days} days`}><small>{x.days || ""}</small><i style={{ height: Math.max(3, (x.days / maxDays) * 54), background: i === weeks.length - 1 ? "var(--primary)" : "var(--primary-soft)" }} /></div>)}</div>
      </Card>
      <Card title="Exercise progress" sub={used.length ? "Estimated one-rep max over time (or best reps / time for bodyweight and timed moves)." : "Log some exercises to see your strength progress here."}>
        {used.length > 0 && (
          <>
            <div className="gl-chips">{used.slice(0, 14).map((u) => <Chip key={u.exId} active={exSel === u.exId} onClick={() => setExId(u.exId)}>{u.name}</Chip>)}</div>
            {exPts.length > 0 && <LineChart raw={exPts} color="var(--primary)" />}
            <div className="gl-stats">
              {!exTimed && bestKg > 0 && <Stat l="Heaviest set" v={fmtW(bestKg, unit)} />}
              {!exTimed && bestE > 0 && <Stat l="Best est. 1RM" v={fmtW(bestE, unit)} />}
              <Stat l={exInfo?.unit === "sec" ? "Longest hold" : exInfo?.unit === "min" ? "Longest session" : "Most reps in a set"} v={`${bestReps}${exInfo?.unit === "sec" ? " s" : exInfo?.unit === "min" ? " min" : ""}`} />
              {totalVol > 0 && <Stat l="Total volume" v={fmtW(totalVol, unit)} />}
            </div>
            <span className="gl-label">Recent sessions</span>
            {entries.filter((e) => e.exId === exSel).sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1)).slice(0, 6).map((e) => <div className="gl-li" key={e.id}><span className="gl-muted">{prettyDate(e.date)}</span><b>{G.setsLine(e, (k) => fmtW(k, unit), G.speedUnitOf(profile))}</b></div>)}
          </>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ EXPORT
function ExportTab() {
  const gym = useGymStore();
  const [paste, setPaste] = useState("");
  const sets = gym.entries.reduce((n, e) => n + G.entrySetCount(e), 0);
  const go = (kind, text, what) => { try { downloadText(gymFileName(kind), text, gymMime(kind)); notify(`${what} downloaded.`, "success"); } catch { notify("Could not create the file. Try again.", "error"); } };
  const restore = async () => {
    const b = parseBackup(paste);
    if (!b) return notify("That is not a FlexFit gym backup. Paste the full text of the .json file.", "error");
    if (!(await confirmAction(`This replaces what is in this browser with the backup (${b.entries.length} exercises, ${b.body.length} body entries).`, { title: "Replace your gym log?", confirmText: "Restore" }))) return;
    replaceGym(b); setPaste(""); notify("Your gym log was restored from the backup.", "success");
  };
  const sync = useRecordSyncStatus();
  const wipe = async () => { if (await confirmAction(sync.on ? "Sync is on, so this removes every logged exercise, measurement and goal from this browser, from your phone and from your account. Download a backup first if you want to keep it." : "This removes every logged exercise, measurement and goal from this browser. Download a backup first if you want to keep it.", { title: "Delete all gym log data?", confirmText: "Delete everything" })) { clearGym(); notify("The gym log is empty.", "success"); } };
  const none = !gym.entries.length && !gym.body.length;
  return (
    <>
      <Card title="Download your data" sub={`${gym.entries.length} exercises (${sets} sets) · ${gym.body.length} body entries`}>
        <p className="gl-muted">Files are made in your browser and saved to your Downloads folder.</p>
        <div className="gl-col">
          <Btn kind="primary" disabled={!gym.entries.length} onClick={() => go("workouts-csv", workoutsCsv(gym.entries, gym.body), "Your workout log")}>Workouts (CSV, one row per set)</Btn>
          <Btn kind="primary" disabled={!gym.body.length} onClick={() => go("body-csv", bodyCsv(gym.body, gym.profile), "Your body log")}>Body weight &amp; measurements (CSV)</Btn>
          <Btn kind="primary" disabled={none} onClick={() => go("backup-json", backupJson(gym), "Your backup")}>Full backup (JSON)</Btn>
        </div>
        <p className="gl-muted">Calories are estimates (MET-based, from your sets and body weight). CSV opens in Excel or Google Sheets. The JSON backup holds everything, including your goal, so you can restore it later.</p>
      </Card>
      <Card title="Restore from a backup" sub="Open your backup file, copy all of its text, paste it here.">
        <textarea className="gl-paste" aria-label="Backup text" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder='{"app":"flexfit-gymlog", …}' rows={5} />
        <Btn kind="primary" disabled={!paste.trim()} onClick={restore}>Restore</Btn>
      </Card>
      {sync.on && syncNoticePending() ? (
        <Card title="Your gym log now syncs" sub="New: on by default for your account">
          <p className="gl-muted">Your exercises, body measurements and goal are now saved to your FlexFit account, so clearing this browser no longer loses them and the phone shows the same log. Nothing is deleted when this starts: what is on each device is combined. Not synced yet: Workout-tab plans and sessions stay on the device they were made on. You can turn this off below at any time.</p>
          <div className="gl-col"><Btn kind="primary" onClick={dismissSyncNotice}>Got it</Btn><Btn onClick={() => setRecordSync(false)}>Turn off sync</Btn></div>
        </Card>
      ) : null}
      <Card title="Sync across my devices" sub={sync.on ? "On for this account" : "Off: your gym log stays in this browser only"}>
        {sync.on ? (
          <>
            <p className="gl-muted">{sync.state === "syncing" ? "Syncing…" : sync.state === "error" ? sync.message : sync.last ? `Up to date · last synced ${new Date(sync.last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Waiting for the first sync…"}{sync.state === "ok" && sync.message ? ` ${sync.message}` : ""}</p>
            <p className="gl-muted">Your exercises, body measurements and goal are saved to your FlexFit account, so the phone and other browsers show the same log. Deleting something on one device deletes it everywhere. Not synced: Workout-tab plans and sessions.</p>
            <div className="gl-col"><Btn kind="primary" onClick={syncRecordsNow}>Sync now</Btn><Btn onClick={() => setRecordSync(false)}>Turn off sync</Btn></div>
          </>
        ) : (
          <>
            <p className="gl-muted">Sync is off for this account. Turn it on to keep the same gym log on this browser and on your phone. Your exercises, body measurements and goal are then saved to your FlexFit account (and included in your account export). Nothing is deleted when you turn it on: what is on each device is combined. Turn it on in the phone app too.</p>
            <Btn kind="primary" onClick={() => setRecordSync(true)}>Turn on sync</Btn>
          </>
        )}
      </Card>
      <Card title="Privacy">
        <p className="gl-muted">{sync.on ? "With sync on, your gym log is kept in this browser and in your FlexFit account (it is in your account export). Clearing the site’s data here no longer loses it: the next sync brings it back." : "Your gym log is stored only in this browser. It isn’t sent to the FlexFit server, isn’t in your account export and isn’t in server backups, so download a backup now and then. Clearing the site’s data erases it. Turn on sync above if you want it on your phone too."} It is kept separately for each account that signs in here.</p>
        <Btn kind="danger" onClick={wipe}>Delete all gym log data</Btn>
      </Card>
    </>
  );
}
