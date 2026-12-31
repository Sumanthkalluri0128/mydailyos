// The Body tab of Workout & Body, in three sections so nothing is buried:
//   Eating = calories, macros, vitamins   Me = body goal setup, how you train + tape measurements   More = the "why" and extras
// The training days themselves (the workouts, logging, week changes) live on Today and My plan: ONE plan, shown once.
// The top card always shows the headline numbers and the one button that matters: "Use this plan" (saves it so Home, Food, the Planner and
// the workouts follow it). Same server API as the phone app: GET /api/body-plan, POST /api/body-plan/apply (server/lib/bodyPlan.js).
// The plan is worked out on the server; `seed` is the answer the page already has, so opening this tab needs no second request.
import { useCallback, useEffect, useState } from "react";
import "./bodyplan.css";
import { apiFetch } from "../config/api";
import { getLocalDate } from "../utils/date";
import { notify } from "../utils/notify";
import { Section, Lines, TrainingSetup, Analysis } from "./TrainingSections";
import { usePersistedChoice } from "../utils/persistedChoice";
import TapeEntry from "../components/TapeEntry";
import TargetsCard from "../components/TargetsCard";
import { useFlag } from "../utils/flagStore";
import { GOALS_FLAG } from "../utils/goalsHub";

const ICON = { lean: "🌿", athletic: "🏃", muscular: "🏋️", balanced: "🧘" };

async function call(path, options) {
  const r = await apiFetch(path, options);
  let j = null;
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j || j.success === false) {
    const err = new Error((j && j.message) || (r.status === 503 ? "The body plan needs a connection." : `Request failed (${r.status})`));
    err.plan = j && j.plan;
    throw err;
  }
  return j;
}

function Stat({ l, v }) {
  return <div className="bp-stat"><small>{l}</small><b>{v}</b></div>;
}
const prefsOf = (plan) => { const sp = plan && plan.training && plan.training.prefs; return sp ? { place: sp.place, level: sp.level, days: sp.days, minutes: sp.minutes, equipment: sp.equipment, limits: sp.limits, focus: sp.focus, weekdays: sp.weekdays || [] } : null; };

export default function BodyPlanPage({ onBack, onSaved, embedded = false, seed = null, startTab = null }) {
  const hub = useFlag(GOALS_FLAG, false); // the body goal is chosen on the Goals screen; this page keeps the training setup
  const [d, setD] = useState(seed);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState(seed ? seed.chosen || "" : "");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = usePersistedChoice("bodyplan-tab", "eating", ["eating", "me", "more"], startTab);
  const [prefs, setPrefs] = useState(() => prefsOf(seed && seed.plan)); // the training setup being edited; previewed on the server, saved with "Use this plan"

  const load = useCallback(async (type, tp) => {
    try {
      const q = new URLSearchParams();
      if (type) q.set("type", type);
      if (tp) for (const k of ["place", "level", "days", "minutes"]) q.set(k, tp[k] ?? "");
      if (tp) q.set("weekdays", (tp.weekdays || []).join(","));
      if (tp) for (const k of ["equipment", "limits", "focus"]) q.set(k, (tp[k] || []).join(","));
      q.set("date", getLocalDate());
      const j = await call(`/api/body-plan?${q}`);
      setD(j); setErr("");
      setPick((p) => type || p || j.chosen || "");
      if (!tp) { const sp = prefsOf(j.plan); if (sp) setPrefs(sp); }
    } catch (e) { setErr(e.message); }
  }, []);
  const changePrefs = (next) => { setPrefs(next); load(pick, next); };
  useEffect(() => { if (!seed) load(); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) {
    return (
      <section className="bp">
        {onBack && <button type="button" className="bp-back" onClick={onBack}>← Back</button>}
        {err ? <p className="bp-err" role="alert">{err} <button type="button" className="bp-link" onClick={() => load()}>Try again</button></p> : <p className="bp-muted">Loading your body plan…</p>}
      </section>
    );
  }

  const plan = d.plan;
  const ready = !!(plan && plan.ready);
  const choose = (id) => { setPick(id); load(id, prefs); };
  const isCurrent = d.chosen === pick;

  const saveTraining = async () => {
    setBusy(true);
    try {
      await call("/api/body-plan/training", { method: "POST", body: JSON.stringify({ training: prefs, date: getLocalDate() }) });
      notify("Training setup saved. Your goals and targets are unchanged.", "success");
      await load(pick, prefs);
      onSaved?.();
    } catch (e) { notify(`Could not save the training setup: ${e.message}`, "error"); } finally { setBusy(false); }
  };

  const apply = async () => {
    setBusy(true);
    try {
      await call("/api/body-plan/apply", { method: "POST", body: JSON.stringify({ type: pick, training: prefs, date: getLocalDate(), recalc: true }) });
      notify("Plan saved. Your calories, macros, quests and training now follow this body goal.", "success");
      await load(pick, prefs);
      onSaved?.();
    } catch (e) { notify(`Could not save the plan: ${e.message}`, "error"); } finally { setBusy(false); }
  };

  const TABS = [["eating", "🍽️", "Eating"], ["me", "📏", "Me"], ["more", "📘", "More"]];

  return (
    <section className="bp">
      {onBack && !embedded && <button type="button" className="bp-back" onClick={onBack}>← Back</button>}
      {!embedded && <h1 className="bp-title">Body plan</h1>}

      {/* Step 1: the goal. Four big buttons, one line of explanation for the chosen one. */}
      {hub ? (
        <div className="bp-card">
          <b>Body goal: {(d.types.find((t) => t.id === d.chosen) || {}).label || "not chosen yet"}</b>
          <button type="button" className="bp-btn" onClick={() => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page: "goals" } }))}>Edit in Goals</button>
          <div className="bp-card">
            <h3 className="bp-h0">How do you train?</h3>
            {plan?.training ? <TrainingSetup options={d.trainingOptions} prefs={prefs} serverPrefs={plan.training.prefs} onChange={changePrefs} /> : <p className="bp-muted">{plan?.message || "Choose a body goal in Goals to set up training."}</p>}
            {plan?.training && <button type="button" className="bp-btn" onClick={saveTraining} disabled={busy}>{busy ? "Saving…" : "Save training setup"}</button>}
          </div>
        </div>
      ) : (
      <>
      <div className="bp-types" role="radiogroup" aria-label="Body goal">
        {d.types.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} className={`bp-type${pick === t.id ? " on" : ""}`} onClick={() => choose(t.id)}>
            <span className="bp-ic" aria-hidden="true">{ICON[t.id] || "🎯"}</span>
            <b>{t.label}{d.chosen === t.id ? " ✓" : ""}</b>
          </button>
        ))}
      </div>
      {pick && <p className="bp-muted">{(d.types.find((t) => t.id === pick) || {}).blurb}</p>}
      </>
      )}
      {err && <p className="bp-err" role="alert">{err}</p>}
      {!hub && !pick && <p className="bp-muted">Pick the body you are aiming for to see your plan.</p>}

      {pick && plan && !ready && (
        <div className="bp-card">
          <b>{plan.reason === "adult-only" ? "Adults only" : "A little more about you first"}</b>
          <p className="bp-muted">{plan.message}</p>
          {plan.reason === "missing-profile" && <button type="button" className="bp-btn" onClick={() => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page: "profile" } }))}>Open my profile</button>}
        </div>
      )}

      {pick && ready && (
        <>
          {plan.safety.filter((s) => s.level !== "info").map((s) => (
            <div key={s.id} className={`bp-card bp-safe${s.level === "alert" ? " alert" : ""}`}><b>{s.title}</b><p className="bp-muted">{s.detail}</p></div>
          ))}

          {/* Step 2: the headline numbers and the one button that saves everything. */}
          <div className="bp-card bp-hero">
            <div className="bp-stats">
              <Stat l="Calories a day" v={plan.calories ? `${plan.calories.toLocaleString()}` : "—"} />
              <Stat l={plan.mode === "recomp" ? "Weight" : "Target weight"} v={plan.mode === "recomp" ? "Hold steady" : `${plan.goal.targetWeightKg} kg`} />
              <Stat l={plan.goal.weeks ? "Time needed" : "Waist goal"} v={plan.goal.weeks ? `~${plan.goal.weeks} weeks` : `${plan.goal.waistCm} cm`} />
              <Stat l="Steps a day" v={plan.steps.toLocaleString()} />
            </div>
            {!hub && <button type="button" className="bp-btn" onClick={apply} disabled={busy}>{busy ? "Saving…" : isCurrent ? "Save my changes" : "Use this plan"}</button>}
          </div>

          {plan.targets && <TargetsCard plan={plan} onSaved={async () => { await load(pick, prefs); onSaved?.(); }} />}

          {/* Step 3: four tabs. */}
          <div className="bp-maintabs" role="tablist" aria-label="Body plan sections">
            {TABS.map(([id, icon, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`bp-mt${tab === id ? " on" : ""}`} onClick={() => setTab(id)}><span aria-hidden="true">{icon}</span>{label}</button>
            ))}
          </div>

          {tab === "eating" && (
            <>
              <div className="bp-card">
                <h3 className="bp-h0">Eat this every day</h3>
                <div className="bp-stats">
                  <Stat l={`Protein (${plan.protein.gPerKg} g per kg)`} v={`${plan.macros.protein} g`} />
                  <Stat l="Carbs" v={`${plan.macros.carbs} g`} />
                  <Stat l={`Fat (${Math.round(plan.fatShare * 100)}% of calories)`} v={`${plan.macros.fat} g`} />
                  <Stat l="Fibre" v={`${plan.fiberG} g`} />
                </div>
                <p className="bp-muted">These are your base numbers. On Home they are resized to each day: earned activity adds carbs and fat, and protein stays the same.</p>
                <p className="bp-muted">Drink about {(plan.waterMl / 1000).toFixed(1)} L of water. Spread protein over 3 or 4 meals so it protects your muscle.</p>
              </div>
              <div className="bp-card">
                <h3 className="bp-h0">Vitamins and minerals to watch</h3>
                <p className="bp-muted">Your needs do not drop when you eat less, so these most often run short.</p>
                {plan.microPriority.map((m) => <p key={m.id} className="bp-micro"><b>{m.label}</b><br /><span className="bp-muted">{m.why}. Try: {m.foods}.</span></p>)}
              </div>
            </>
          )}

          {tab === "me" && (
            <>
              {!hub && (
              <div className="bp-card">
                <h3 className="bp-h0">How do you train?</h3>
                <TrainingSetup options={d.trainingOptions} prefs={prefs} serverPrefs={plan.training.prefs} onChange={changePrefs} />
                <p className="bp-muted">Your plan updates as you tap. Press “Use this plan” above to keep it, then open Today.</p>
              </div>
              )}
              <div className="bp-card">
                <h3 className="bp-h0">Measurements</h3>
                <Lines items={plan.shape} />
                {plan.targets && (
                  <div className="bp-tape">
                    <p className="bp-muted">Your current measurements (cm). Add or correct them any time.</p>
                    <TapeEntry
                      date={getLocalDate()} types={plan.targets.map((m) => m.type)} hints={Object.fromEntries(plan.tape.map((m) => [m.type, m.how]))} saveLabel="Save measurements"
                      onResult={(r) => { if (r.ok) { notify("Saved. Your plan is updated with these measurements.", "success"); load(pick, prefs); } else notify(`Could not save: ${r.message}`, "error"); }} />
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "more" && (
            <>
              <Section title="Your body analysis"><Analysis a={plan.analysis} /></Section>
              <Section title="Where this plan comes from">
                <Lines items={[
                  "Calories and pace: your height, weight, age and sex through the Mifflin-St Jeor energy equation, with a safe floor and a loss pace capped near 1 percent of body weight a week.",
                  "Body fat: the US Navy tape method when you add waist and neck (and hips), otherwise the Deurenberg estimate from BMI, age and sex. Both can be off by a few points.",
                  "Muscle index (FFMI) and target body-fat bands: common sports-science reference ranges, used as guides, not as judgements.",
                  "Training: progressive overload with double progression, 10 to 20 hard sets per muscle a week, and stopping with reps in reserve. These are widely used strength-training principles (for example from ACSM position stands and hypertrophy research).",
                  "Cardio zones: Tanaka maximum heart rate. Activity calories: MET values from the Compendium of Physical Activities.",
                  "Adapting: the plan reads the sessions you log. Hit the top of the rep range and the weight goes up a small step; reps dip two sessions in a row and it eases off; skip a week and it slides sessions along; come back after a break and it starts a little lighter; do more than planned for weeks with good recovery and it offers an extra day.",
                  "This is general guidance, not medical advice or a diagnosis. If something hurts, or you have a health condition, check with a doctor or physiotherapist.",
                ]} />
              </Section>
              <Section title="About this plan">
                <div className="bp-stats">
                  <Stat l="Healthy range" v={`${plan.goal.bodyFatBand[0]} to ${plan.goal.bodyFatBand[1]}%`} />
                  {plan.mode === "lose" && <Stat l="Pace" v={`${plan.goal.weeklyPaceKg} kg / week`} />}
                </div>
                {plan.notes.map((n, i) => <p key={i} className="bp-muted">{n}</p>)}
              </Section>
              {plan.checkpoints.length > 0 && <Section title="Checkpoints"><Lines items={plan.checkpoints.map((c) => `Week ${c.week}: about ${c.weightKg} kg. ${c.check}`)} /></Section>}
              <p className="bp-muted">Targets are estimates to start from, not medical advice. If you have a health condition, are pregnant or breastfeeding, check with your doctor.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
