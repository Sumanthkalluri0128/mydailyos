// Saving a profile form. Only what the person CHANGED is sent (a form loaded earlier must never put old values back), and a typed weight
// is a weigh-in (POST /api/weight), never a direct write to the profile.
import { WEIGHT_RANGE_TEXT, isValidWeightKg } from './weightRange.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The parts of `after` that differ from `before` (nested objects compared key by key). */
function changedFields(before, after) {
  const out = {};
  for (const [key, value] of Object.entries(after || {})) {
    const old = before ? before[key] : undefined;
    if (isObject(value)) {
      const inner = changedFields(old || {}, value);
      if (Object.keys(inner).length) out[key] = inner;
    } else if (!Object.is(value, old)) out[key] = value;
  }
  return out;
}

/** An edited form against the form as loaded: { weightKg (null = not changed or left empty), patch (the rest of what changed) }. */
function splitProfileSave(before, after) {
  const patch = changedFields(before, after);
  const weightKg = patch.currentWeightKg === undefined ? null : patch.currentWeightKg;
  delete patch.currentWeightKg;
  return { weightKg, patch };
}

/** The weigh-in first: if it is refused or fails, nothing else is saved and the error reaches the form. */
async function saveWithWeighIn({ weightKg, patch, postWeight, patchProfile }) {
  const hasWeight = weightKg !== null && weightKg !== undefined && weightKg !== '';
  if (hasWeight && !isValidWeightKg(weightKg)) throw new Error(WEIGHT_RANGE_TEXT);
  if (hasWeight) await postWeight(Number(weightKg));
  return Object.keys(patch || {}).length ? patchProfile(patch) : null;
}

export { changedFields, splitProfileSave, saveWithWeighIn };
