import { CHOICES_FLAG } from "../utils/workoutChoice";
import { useFlag } from "../utils/flagStore";
// The one Goals screen (flag "goals-hub"): Main goal, Daily targets, My goals, Rewards. It reads and writes the same fields
// as the old Profile, Body plan and My plan screens, through the same routes, so every server safety check still applies.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../config/api";
import { getLocalDate } from "../utils/date";
import { notify } from "../utils/notify";
import { refreshCtx } from "../motion/ctxStore";
import { expectedEnergy } from "../utils/energy";
import { PACES, dailyFormOf, dailyChanges, bodyTypeEffects } from "../utils/goalsHub";
import { useGymStore } from "../utils/gymStore";
import { withSharedWeight, METRIC_LABEL } from "../utils/gymMath";
import NorthStarPanel from "./NorthStarPanel";
import WeightReveal from "./WeightReveal";
import { GoalCard, FocusCard, LevelBar, BadgeShelf, DetailsPanel } from "./simple/SimpleProgress";
import { useSimple, refreshSimple } from "./simple/useSimple";

const call = async (path, method = "GET", body) => {
  const r = await apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(j.message || "Something went wrong");
  return j;
};
const saveGoals = (goals) => call("/api/profile", "PATCH", { goals, today: getLocalDate() });
const goTo = (page) => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page } }));

function BodyType({ tick, hide, onSaved }) {
  const [d, setD] = useState(null);
  const [ask, setAsk] = useState(null); // { id, label, effects, choice }
  const [busy, setBusy] = useState(false);
  useEffect(() => { call(`/api/body-plan?date=${getLocalDate()}`).then(setD).catch(() => {}); }, [tick]);
  if (!d) return null;
  const pick = async (t) => {
    setBusy(true);
    try {
      const j = await call(`/api/body-plan?type=${t.id}&date=${getLocalDate()}`);
      if (!j.plan?.ready) { notify(j.plan?.message || "Add your age, height and weight in Profile first.", "error"); return; }
      let choice = null;
      if (j.plan.mode === "lose") choice = (await call(`/api/plan/preview?targetKg=${j.plan.goal.targetWeightKg}&today=${getLocalDate()}`).catch(() => ({}))).startChoice || null;
      setAsk({ id: t.id, label: t.label, effects: bodyTypeEffects(j.plan), warnings: (j.plan.safety || []).filter((s) => s.level !== "info"), choice });
    } catch (e) { notify(e.message, "error"); } finally { setBusy(false); }
  };
  const apply = async (startMode) => {
    setBusy(true);
    try {
      await call("/api/body-plan/apply", "POST", { type: ask.id, date: getLocalDate(), recalc: true, ...(startMode ? { startMode } : {}) });
      notify("Body goal saved.", "success"); setAsk(null); onSaved();
    } catch (e) { notify(`Could not save: ${e.message}`, "error"); } finally { setBusy(false); }
  };
  return (
    <div className="fl-card">
      <h3>Body type</h3>
      <div role="group" aria-label="Body type">{d.types.map((t) => <button key={t.id} type="button" className={`fl-chip ${d.chosen === t.id ? "on" : ""}`} aria-pressed={d.chosen === t.id} disabled={busy} onClick={() => pick(t)}>{t.label}</button>)}</div>
      {ask && (
        <div className="fl-preview" role="alertdialog" aria-label={`Use the ${ask.label} body plan`}>
          <strong>Use “{ask.label}”?</strong>
          {ask.warnings.map((w) => <p key={w.id} className="ink">💛 <b>{w.title}</b>. {w.detail}</p>)}
          {hide ? <p className="ink">This updates your goal weight, pace, steps, calories and protein.</p> : ask.effects.map((line) => <p key={line} className="ink">{line}</p>)}
          {ask.choice ? (
            <>
              <button type="button" className="fl-btn" disabled={busy} onClick={() => apply("keep")}>Save and keep my old start</button>
              <button type="button" className="fl-btn ghost" disabled={busy} onClick={() => apply("fresh")}>Save and start fresh</button>
            </>
          ) : <button type="button" className="fl-btn" disabled={busy} onClick={() => apply()}>Save this body type</button>}
          <button type="button" className="fl-chip" onClick={() => setAsk(null)}>Cancel</button>
        </div>
      )}
      <button type="button" className="sp-btn" onClick={() => goTo("bodyPlan")}>See the full body plan</button>
    </div>
  );
}

function PaceAndWeight({ profile, hide, onSaved }) {
  const g = profile.goals || {};
  const plan = expectedEnergy(profile);
  const save = async (goals, ok) => { try { await saveGoals(goals); notify(ok, "success"); onSaved(); } catch (e) { notify(e.message, "error"); } };
  const paces = PACES.includes(g.weeklyPaceKg) || !g.weeklyPaceKg ? PACES : [...PACES, g.weeklyPaceKg];
  return (
    <div className="fl-card">
      <h3>Pace</h3>
      <p>Kilograms a week. Saving a date above works the pace out again.</p>
      <div role="group" aria-label="Weight-change pace">{paces.map((p) => <button key={p} type="button" className={`fl-chip ${g.weeklyPaceKg === p ? "on" : ""}`} aria-pressed={g.weeklyPaceKg === p} onClick={() => save({ weeklyPaceKg: p }, "Pace saved.")}>{p} kg</button>)}</div>
      {plan?.paceCapped && !hide && <p className="ink">For safety your calories are set for {plan.pace} kg a week, slower than the pace you chose.</p>}
      {g.targetWeightKg != null && <button type="button" className="sp-btn" onClick={() => window.confirm("Remove your goal weight?") && save({ targetWeightKg: null }, "Goal weight removed.")}>Remove goal weight</button>}
    </div>
  );
}

const BOXES = [["protein", "Protein (g)", "Automatic"], ["water", "Water (ml)"], ["steps", "Steps"], ["exercise", "Exercise minutes"]];

function DailyTargets({ profile, targets, hide, onSaved }) {
  const [loaded, setLoaded] = useState(() => dailyFormOf(profile));
  const [form, setForm] = useState(loaded);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [adv, setAdv] = useState(false);
  const seen = useRef(loaded);
  // A newer saved profile replaces the boxes the person has not typed in.
  useEffect(() => {
    const next = dailyFormOf(profile), was = seen.current;
    seen.current = next;
    setLoaded(next);
    setForm((f) => Object.fromEntries(Object.keys(next).map((k) => [k, f[k] === was[k] ? next[k] : f[k]])));
  }, [profile]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const dirty = Object.keys(form).some((k) => form[k] !== loaded[k]);

  const submit = async (e) => {
    e.preventDefault();
    const { goals, checks, error } = dailyChanges(loaded, form);
    if (error) { setProblem(error); return; }
    setBusy(true); setProblem("");
    try {
      for (const c of checks) {
        const r = await call("/api/goals/check-target", "POST", { key: c.key, value: c.value }).catch((er) => ({ ok: false, note: er.message }));
        // ok:false means refused: nothing at all is saved, and the box shows the nearest safe number.
        if (!r.ok) { setProblem(r.note || "That number is not safe to save."); if (r.value != null) setForm((f) => ({ ...f, [c.key]: String(r.value) })); return; }
        goals[c.field] = r.value;
      }
      if (Object.keys(goals).length) { await saveGoals(goals); notify("Targets saved.", "success"); }
      const saved = { ...form, ...Object.fromEntries(checks.map((c) => [c.key, String(goals[c.field])])) };
      seen.current = saved; setLoaded(saved); setForm(saved); onSaved();
    } catch (er) { setProblem(er.message); } finally { setBusy(false); }
  };

  return (
    <form className="fl-card" onSubmit={submit}>
      {hide ? <p>Calorie numbers are hidden.</p> : (
        <>
          <label className="fl-field">Calories
            <select value={form.calorieMode} onChange={set("calorieMode")}>
              <option value="auto">Automatic (recommended)</option>
              <option value="manual">My own number</option>
            </select>
          </label>
          {form.calorieMode === "manual" && <label className="fl-field">Calories a day (kcal)<input inputMode="numeric" value={form.calories} onChange={set("calories")} /></label>}
        </>
      )}
      {BOXES.map(([k, label, placeholder]) => <label key={k} className="fl-field">{label}<input inputMode="decimal" value={form[k]} placeholder={placeholder} onChange={set(k)} /></label>)}
      {problem && <p className="ink" role="alert">{problem}</p>}
      <button type="submit" className="fl-btn" disabled={busy || !dirty}>{busy ? "Saving…" : "Save targets"}</button>
      {targets && !hide && (
        <>
          <button type="button" className="sp-btn" aria-expanded={adv} onClick={() => setAdv(!adv)}>{targets.copy.advanced}</button>
          {adv && targets.advanced.map((r) => <div key={r.id} className="sp-target"><div className="sp-row"><b>{r.label}</b><span>{r.value != null ? `${r.value} ${r.unit}` : ""}</span></div><p className="sp-muted">{r.why}</p></div>)}
        </>
      )}
    </form>
  );
}

// Read only: these targets belong to the Gym log. Nothing on this screen writes to them.
function GymTargets({ goalWeightKg }) {
  const choices = useFlag(CHOICES_FLAG, false);
  const { goal: saved } = useGymStore();
  const goal = withSharedWeight(saved, goalWeightKg);
  const rows = goal ? [["weightKg", goal.weightKg, "kg"], ["bodyFat", goal.bodyFat, "%"], ...Object.entries(goal.sites || {}).map(([k, v]) => [k, v, "cm"])].filter(([, v]) => Number(v) > 0) : [];
  return (
    <div className="fl-card">
      <h3>Gym-log body targets</h3>
      {rows.length === 0 ? <p>No body targets set in the {choices ? "Log" : "Gym log"} yet.</p> : rows.map(([k, v, unit]) => <div key={k} className="fl-row"><span>{METRIC_LABEL[k] || k}</span><b>{k === "weightKg" ? <WeightReveal compact reaction={false} text={`${v} ${unit}`} /> : `${v} ${unit}`}</b></div>)}
      {goal?.targetDate && <p>By {goal.targetDate}</p>}
      <button type="button" className="sp-btn" onClick={() => goTo("gymlog")}>Edit in {choices ? "Log" : "Gym log"}</button>
    </div>
  );
}

export default function GoalsHub({ stickers, ownGoals }) {
  const [d] = useSimple();
  const [profile, setProfile] = useState(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const loadProfile = useCallback(() => call("/api/profile").then((j) => { setProfile(j.profile); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { loadProfile(); }, [loadProfile, tick]);
  const saved = useCallback(() => { setTick((n) => n + 1); refreshSimple(true); refreshCtx(true); }, []);
  const hide = !!(d?.hideNumbers || profile?.safety?.hideNumbers);
  const retry = err && <p className="gp-err" role="alert">{err} <button type="button" className="sp-btn" onClick={loadProfile}>Try again</button></p>;

  return (
    <>
      <h2 id="gh-main">Main goal</h2>
      {d?.safety?.flags?.map((f) => <div key={f.id || f.title} className="sp-card"><h3>💛 {f.title}</h3><p className="sp-muted">{f.detail}</p></div>)}
      <GoalCard d={d} onOpen={() => document.getElementById("gh-main")?.scrollIntoView()} />
      <NorthStarPanel show={["goal"]} tick={tick} onChange={saved} />
      {profile && <PaceAndWeight profile={profile} hide={hide} onSaved={saved} />}
      <BodyType tick={tick} hide={hide} onSaved={saved} />
      <NorthStarPanel show={["break", "events"]} tick={tick} onChange={saved} />

      <h2>Daily targets</h2>
      {retry}
      <FocusCard d={d} hide={hide} />
      {profile ? <DailyTargets profile={profile} targets={d?.targets} hide={hide} onSaved={saved} /> : !err && <p className="sp-muted">Loading…</p>}

      <h2>My goals</h2>
      <div className="sp-card">{ownGoals}</div>
      <GymTargets goalWeightKg={profile?.goals?.targetWeightKg} />

      <details className="sp-card sp-details">
        <summary>Rewards: stickers, levels, badges, your own rewards</summary>
        <LevelBar d={d} />
        <BadgeShelf d={d} />
        <DetailsPanel d={d} />
        <NorthStarPanel show={["rewards"]} tick={tick} onChange={saved} />
        {stickers}
      </details>

      <details className="sp-card sp-details">
        <summary>What if…? and safety settings</summary>
        <NorthStarPanel show={["whatif", "safety"]} tick={tick} onChange={saved} />
      </details>
    </>
  );
}
