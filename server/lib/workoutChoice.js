// GENERATED from packages/shared/src/workoutChoice.js. Do not edit this copy: change the source, then run: node tools/syncShared.mjs
// The two workout choices (flag "workout-choices"): "Recommended plan" and "My own plan". Server, web and phone all use this file.
// Nothing new is stored: the choice is still the saved source ('auto' | 'classic' | 'custom:<id>'), so older apps read and write it as before.
// Pure: no database, network or React.
const CHOICES_FLAG = 'workout-choices';
const CHOICE_LABEL = { recommended: 'Recommended plan', own: 'My own plan', classic: 'Classic 7-day' };
const ARC_CLOSED_MESSAGE = 'Training arcs are closed to new starts. If you are part-way through one, you can finish it.';

/** 'classic' only when the person picked Classic themselves: they stay on it until they switch. 'auto' falling back to Classic is still 'recommended'. */
function choiceOf(source) {
  if (String(source || '').startsWith('custom:')) return 'own';
  return source === 'classic' ? 'classic' : 'recommended';
}

/** What the screens call the plan in use. name: the person's own plan's name. */
function choiceTitle(source, name) {
  const c = choiceOf(source);
  return c === 'own' && name ? `${CHOICE_LABEL.own}: ${name}` : CHOICE_LABEL[c];
}

module.exports = { CHOICES_FLAG, CHOICE_LABEL, ARC_CLOSED_MESSAGE, choiceOf, choiceTitle };
