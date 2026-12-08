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
import { useT } from "../i18n";

const ICON = { lean: "🌿", athletic: "🏃", muscular: "🏋️", balanced: "🧘" };
const TAPE_LABEL = { waist: "Waist", neck: "Neck", hips: "Hips", chest: "Chest", arm: "Upper arm", thigh: "Thigh" };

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
  const { t } = useT();
  const [d, setD] = useState(seed);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState(seed ? seed.chosen || "" : "");
  const [vals, setVals] = useState({});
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
        {onBack && <button type="button" className="bp-back" onClick={onBack}>{t("ui.bodyplanpage.back")}</button>}
        {err ? <p className="bp-err" role="alert">{err} <button type="button" className="bp-link" onClick={() => load()}>{t("ui.bodyplanpage.try-again")}</button></p> : <p className="bp-muted">{t("ui.bodyplanpage.loading-your-body-plan")}</p>}
      </section>
    );
  }

  const plan = d.plan;
  const ready = !!(plan && plan.ready);
  const choose = (id) => { setPick(id); load(id, prefs); };
  const isCurrent = d.chosen === pick;

  const saveTape = async () => {
    const entries = Object.entries(vals).filter(([, v]) => Number(v) > 0);
    if (!entries.length) return;
    setBusy(true);
    try {
      for (const [type, v] of entries) await call("/api/health-logs", { method: "POST", body: JSON.stringify({ type, date: getLocalDate(), value: Number(v), source: "manual" }) });
      setVals({}); notify("Saved. Your plan is updated with these measurements.", "success"); await load(pick, prefs);
    } catch (e) { notify(`Could not save: ${e.message}`, "error"); } finally { setBusy(false); }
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
      {onBack && !embedded && <button type="button" className="bp-back" onClick={onBack}>{t("ui.bodyplanpage.back")}</button>}
      {!embedded && <h1 className="bp-title">{t("ui.bodyplanpage.body-plan")}</h1>}

      {/* Step 1: the goal. Four big buttons, one line of explanation for the chosen one. */}
      <div className="bp-types" role="radiogroup" aria-label={t("ui.bodyplanpage.body-goal")}>
        {d.types.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} className={`bp-type${pick === t.id ? " on" : ""}`} onClick={() => choose(t.id)}>
            <span className="bp-ic" aria-hidden="true">{ICON[t.id] || "🎯"}</span>
            <b>{t.label}{d.chosen === t.id ? " ✓" : ""}</b>
          </button>
        ))}
      </div>
      {pick && <p className="bp-muted">{(d.types.find((t) => t.id === pick) || {}).blurb}</p>}
      {err && <p className="bp-err" role="alert">{err}</p>}
      {!pick && <p className="bp-muted">{t("ui.bodyplanpage.pick-the-body-you-are")}</p>}

      {pick && plan && !ready && (
        <div className="bp-card">
          <b>{plan.reason === "adult-only" ? "Adults only" : "A little more about you first"}</b>
          <p className="bp-muted">{plan.message}</p>
          {plan.reason === "missing-profile" && <button type="button" className="bp-btn" onClick={() => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page: "profile" } }))}>{t("ui.bodyplanpage.open-my-profile")}</button>}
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
              <Stat l={plan.mode === "lose" ? "Target weight" : "Weight"} v={plan.mode === "lose" ? `${plan.goal.targetWeightKg} kg` : "Hold steady"} />
              <Stat l={plan.mode === "lose" ? "Time needed" : "Waist goal"} v={plan.mode === "lose" ? `~${plan.goal.weeks} weeks` : `${plan.goal.waistCm} cm`} />
              <Stat l="Steps a day" v={plan.steps.toLocaleString()} />
            </div>
            <button type="button" className="bp-btn" onClick={apply} disabled={busy}>{busy ? "Saving…" : isCurrent ? "Save my changes" : "Use this plan"}</button>
          </div>

          {/* Step 3: four tabs. */}
          <div className="bp-maintabs" role="tablist" aria-label={t("ui.bodyplanpage.body-plan-sections")}>
            {TABS.map(([id, icon, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`bp-mt${tab === id ? " on" : ""}`} onClick={() => setTab(id)}><span aria-hidden="true">{icon}</span>{label}</button>
            ))}
          </div>

          {tab === "eating" && (
            <>
              <div className="bp-card">
                <h3 className="bp-h0">{t("ui.bodyplanpage.eat-this-every-day")}</h3>
                <div className="bp-stats">
                  <Stat l={`Protein (${plan.protein.gPerKg} g per kg)`} v={`${plan.macros.protein} g`} />
                  <Stat l="Carbs" v={`${plan.macros.carbs} g`} />
                  <Stat l={`Fat (${Math.round(plan.fatShare * 100)}% of calories)`} v={`${plan.macros.fat} g`} />
                  <Stat l="Fibre" v={`${plan.fiberG} g`} />
                </div>
                <p className="bp-muted">{t("ui.bodyplanpage.these-are-your-base-numbers")}</p>
                <p className="bp-muted">Drink about {(plan.waterMl / 1000).toFixed(1)} L of water. Spread protein over 3 or 4 meals so it protects your muscle.</p>
              </div>
              <div className="bp-card">
                <h3 className="bp-h0">{t("ui.bodyplanpage.vitamins-and-minerals-to-watch")}</h3>
                <p className="bp-muted">{t("ui.bodyplanpage.your-needs-do-not-drop")}</p>
                {plan.microPriority.map((m) => <p key={m.id} className="bp-micro"><b>{m.label}</b><br /><span className="bp-muted">{m.why}. Try: {m.foods}.</span></p>)}
              </div>
            </>
          )}

          {tab === "me" && (
            <>
              <div className="bp-card">
                <h3 className="bp-h0">{t("ui.bodyplanpage.how-do-you-train")}</h3>
                <TrainingSetup options={d.trainingOptions} prefs={prefs} serverPrefs={plan.training.prefs} onChange={changePrefs} />
                <p className="bp-muted">{t("ui.bodyplanpage.your-plan-updates-as-you")}</p>
              </div>
              <div className="bp-card">
                <h3 className="bp-h0">{t("ui.bodyplanpage.measurements")}</h3>
                <Lines items={plan.shape} />
                {plan.tape.length > 0 && (
                  <div className="bp-tape">
                    <p className="bp-muted">{t("ui.bodyplanpage.add-tape-measurements-cm-more")}</p>
                    {plan.tape.map((m) => (
                      <label key={m.type} className="bp-field">
                        <span>{TAPE_LABEL[m.type] || m.type} (cm)</span>
                        <input type="number" inputMode="decimal" min="1" step="0.1" value={vals[m.type] || ""} placeholder={m.how} onChange={(e) => setVals((x) => ({ ...x, [m.type]: e.target.value }))} />
                      </label>
                    ))}
                    <button type="button" className="bp-btn ghost" onClick={saveTape} disabled={busy || !Object.values(vals).some((v) => Number(v) > 0)}>{busy ? "Saving…" : "Save measurements"}</button>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "more" && (
            <>
              <Section title={t("ui.bodyplanpage.your-body-analysis")}><Analysis a={plan.analysis} /></Section>
              <Section title={t("ui.bodyplanpage.where-this-plan-comes-from")}>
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
              <Section title={t("ui.bodyplanpage.about-this-plan")}>
                <div className="bp-stats">
                  <Stat l="Healthy range" v={`${plan.goal.bodyFatBand[0]} to ${plan.goal.bodyFatBand[1]}%`} />
                  {plan.mode === "lose" && <Stat l="Pace" v={`${plan.goal.weeklyPaceKg} kg / week`} />}
                </div>
                {plan.notes.map((n, i) => <p key={i} className="bp-muted">{n}</p>)}
              </Section>
              {plan.checkpoints.length > 0 && <Section title={t("ui.bodyplanpage.checkpoints")}><Lines items={plan.checkpoints.map((c) => `Week ${c.week}: about ${c.weightKg} kg. ${c.check}`)} /></Section>}
              <p className="bp-muted">{t("ui.bodyplanpage.targets-are-estimates-to-start")}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
