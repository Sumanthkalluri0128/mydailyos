// The one Goals screen (flag "goals-hub"): what each save sends, worked out from what the person CHANGED.
// Same fields as the old Profile / Body plan / My plan screens, so nothing is migrated. Pure: no React, no storage, no network.
const GOALS_FLAG = 'goals-hub';
const PACES = [0.25, 0.5, 0.75, 1];

const text = (x) => (x === null || x === undefined ? '' : String(x));
const num = (x) => Number(String(x).trim().replace(',', '.'));

/** The Daily targets boxes, from a saved profile. Blank protein = automatic. */
function dailyFormOf(profile) {
  const g = (profile && profile.goals) || {};
  return {
    calorieMode: g.calorieMode === 'manual' ? 'manual' : 'auto',
    calories: text(g.calorieTarget ?? 1800),
    protein: text(g.proteinTarget),
    water: text(g.waterTargetMl ?? 3000),
    steps: text(g.stepsTarget ?? 10000),
    exercise: text(g.exerciseMinutesTarget ?? 30),
  };
}

/**
 * What a Daily targets save must do: { goals (only what changed), checks [{ key, field, value }] for POST /api/goals/check-target, error }.
 * An untouched box is never sent, so an old screen can never put an old number back.
 */
function dailyChanges(loaded, form) {
  const goals = {};
  const checks = [];
  const changed = (k) => form[k].trim() !== loaded[k].trim();
  const fail = (error) => ({ goals: {}, checks: [], error });
  const check = (key, field, raw, label) => {
    const value = num(raw);
    if (!String(raw).trim() || !Number.isFinite(value)) return `Enter a number for ${label}.`;
    goals[field] = value;
    checks.push({ key, field, value });
    return '';
  };
  let error = '';
  if (form.calorieMode !== loaded.calorieMode) goals.calorieMode = form.calorieMode;
  if (form.calorieMode === 'manual' && (form.calorieMode !== loaded.calorieMode || changed('calories'))) error = check('calories', 'calorieTarget', form.calories, 'calories');
  if (!error && changed('protein')) {
    if (!form.protein.trim()) goals.proteinTarget = null; else error = check('protein', 'proteinTarget', form.protein, 'protein');
  }
  if (!error && changed('water')) error = check('water', 'waterTargetMl', form.water, 'water');
  if (!error && changed('steps')) error = check('steps', 'stepsTarget', form.steps, 'steps');
  if (!error && changed('exercise')) {
    const m = num(form.exercise);
    if (!(m >= 1 && m <= 1440)) error = 'Exercise minutes must be between 1 and 1440.';
    else goals.exerciseMinutesTarget = m;
  }
  return error ? fail(error) : { goals, checks, error: '' };
}

/** What choosing a body type will change, in words, from the plan the server previews (GET /api/body-plan?type=). Shown before applying. */
function bodyTypeEffects(plan) {
  if (!plan || !plan.ready) return [];
  const under = (plan.safety || []).some((s) => s.id === 'underweight');
  const out = [];
  if (under) out.push('Goal weight is removed (no weight-loss target while underweight).');
  else {
    out.push(plan.mode === 'lose' ? `Goal weight becomes ${plan.goal.targetWeightKg} kg at ${plan.goal.weeklyPaceKg} kg a week.` : 'Goal weight is removed: this body goal holds your weight.');
    out.push(`Steps become ${Number(plan.steps).toLocaleString('en-US')} a day.`);
  }
  out.push('Calories and protein go back to automatic.');
  return out;
}

export { GOALS_FLAG, PACES, dailyFormOf, dailyChanges, bodyTypeEffects };
