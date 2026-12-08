// Safety layer. Gamifying weight needs guard rails: underweight and rapid-loss warnings, a very-low-intake check, "hide numbers" mode,
// and a tone check so nothing we write shames the person.
const { goalDirection } = require('./energy');
const { maxSafeWeeklyLossKg } = require('./trendWeight');
const { maxSafeWeeklyGainKg } = require('./energy');

const bmi = (kg, cm) => (kg > 0 && cm > 0 ? kg / ((cm / 100) ** 2) : null);

/**
 * @param profile      Profile-like (currentWeightKg, heightCm, sex, goals.targetWeightKg, safety.hideNumbers)
 * @param trendRate    kg/week from the trend line (negative = losing), or null
 * @param avgIntake7   average logged kcal over the last 7 days, and `loggedDays7`
 */
function safetyReport({ profile = {}, trendRate = null, avgIntake7 = null, loggedDays7 = 0, restriction = null }) {
  const flags = [];
  const w = Number(profile.currentWeightKg), h = Number(profile.heightCm);
  const goals = profile.goals || {};
  const direction = goalDirection(w, goals.targetWeightKg);
  const floor = require('./energy').calorieFloorOf(profile);
  const nowBmi = bmi(w, h), goalBmi = bmi(Number(goals.targetWeightKg), h);

  if (nowBmi !== null && nowBmi < 18.5 && direction === 'lose') flags.push({ id: 'underweight', severity: 'alert', title: 'Your weight is already in the low range', detail: 'For your height, losing more is not recommended. We have paused weight-loss rewards. Please talk to a doctor or dietitian about a healthy plan.' });
  else if (goalBmi !== null && goalBmi < 18.5 && direction === 'lose') flags.push({ id: 'goal-too-low', severity: 'alert', title: 'That goal weight is below the healthy range', detail: `For your height a healthy goal is at least ${Math.round(18.5 * ((h / 100) ** 2) * 10) / 10} kg. Pick a goal at or above that.` });

  if (trendRate !== null && direction === 'lose' && -trendRate > maxSafeWeeklyLossKg(w) * 1.2) flags.push({ id: 'rapid-loss', severity: 'alert', title: 'You are losing faster than is healthy', detail: `Your trend is down about ${Math.round(-trendRate * 100) / 100} kg a week. Around ${maxSafeWeeklyLossKg(w)} kg (1% of body weight) is the limit we recommend. Eating a little more protects muscle and energy.` });
  if (avgIntake7 !== null && loggedDays7 >= 4 && avgIntake7 < floor * 0.9) flags.push({ id: 'low-intake', severity: 'notice', title: 'Your intake looks very low', detail: `You average about ${Math.round(avgIntake7)} kcal on logged days, below the ${floor} kcal we treat as a safe minimum. If some meals are missing from the log, add them; if not, please eat a little more.` });
  if (direction === 'lose' && Number(goals.weeklyPaceKg) > maxSafeWeeklyLossKg(w)) flags.push({ id: 'pace-high', severity: 'notice', title: 'Your chosen pace is above the recommended rate', detail: `The recommended maximum for you is about ${maxSafeWeeklyLossKg(w)} kg a week, so your calorie target is worked out at that pace.` });

  if (direction === 'gain' && Number(goals.weeklyPaceKg) > maxSafeWeeklyGainKg(w)) flags.push({ id: 'gain-pace-high', severity: 'notice', title: 'Your chosen gaining pace is above the recommended rate', detail: `Gaining faster than about ${maxSafeWeeklyGainKg(w)} kg a week (0.5% of body weight) is mostly fat, so your calorie target is worked out at that pace.` });

  // Growing bodies need enough food: this app's deficit targets are for adults. Under 18 the plan is maintenance (lib/energy.js never works out a deficit),
  // and this flag says why. A flag, never a number to chase.
  const energy = require('./energy');
  if (energy.isMinor(profile) && direction === 'lose') flags.push({ id: 'minor', severity: 'alert', title: 'Weight-loss targets are meant for adults', detail: 'Growing bodies need enough food, so your calorie target is set to maintenance, not a deficit. Please talk with a parent or a doctor before changing how you eat. The app will not push you to eat less.' });
  // A calorie number typed by hand is raised to the safe minimum; say so instead of quietly changing it.
  const plan = energy.expectedEnergy(profile);
  if (plan && plan.manualBelowFloor) flags.push({ id: 'manual-below-floor', severity: 'alert', title: 'Your own calorie target is below the safe minimum', detail: `You asked for ${plan.manualAsked} kcal a day. The app uses ${plan.floor} kcal, the lowest it will plan for you. If a doctor or dietitian has set a lower number for you, follow their advice, and please keep them involved.` });
  // Very low days, or very low days followed by very big ones: tiring, hard to keep up, and worth a kind word. Never a diagnosis.
  if (restriction && restriction.flagged) flags.push({ id: 'restriction-pattern', severity: 'notice', title: 'Eating very little on some days?', detail: 'Very low days, or very low days followed by very big ones, are tiring and hard to keep up. Steady, enough food usually works better. If food feels stressful or out of your control, talking with someone you trust or a doctor can help.' });
  const level = flags.some((f) => f.severity === 'alert') ? 'alert' : flags.length ? 'notice' : 'ok';
  return { level, flags, hideNumbers: !!profile.safety?.hideNumbers, pauseWeightRewards: flags.some((f) => f.id === 'underweight' || f.id === 'goal-too-low') };
}

// Words and phrases we never use. Messages in this app are checked against this list in the tests.
const SHAME = /\b(cheat(ed|ing)?|blew it|fail(ed|ure)?|guilty|guilt|bad day|burn(ed)? (it|that) off|earn (your|that) (food|meal)|punish|disgusting|lazy|pathetic|sinful|gluttony|no excuses)\b/i;
const toneCheck = (text) => { const m = String(text || '').match(SHAME); return { ok: !m, match: m ? m[0] : null }; };

module.exports = { safetyReport, toneCheck, SHAME, bmi };
