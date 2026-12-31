// The ONE valid body-weight range in kg. The server, the website, the phone and every weight input use it.
const WEIGHT_MIN_KG = 20;
const WEIGHT_MAX_KG = 400;
const WEIGHT_RANGE_TEXT = `Enter a weight between ${WEIGHT_MIN_KG} and ${WEIGHT_MAX_KG} kg.`;
const isValidWeightKg = (v) => {
  if (v === null || v === undefined || v === '') return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= WEIGHT_MIN_KG && n <= WEIGHT_MAX_KG;
};

export { WEIGHT_MIN_KG, WEIGHT_MAX_KG, WEIGHT_RANGE_TEXT, isValidWeightKg };
