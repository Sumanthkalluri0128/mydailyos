// Target tape measurements (cm) for a body goal. These are ESTIMATES to aim at, not promises:
//  - with a current reading, the site is scaled by how much body weight is planned to change (the waist moves most when leaning,
//    arms, chest and thighs most when bulking);
//  - without one, it is a typical proportion of height for that body type, adjusted for the target weight.
// A number the person typed (goals.targetMeasures) always wins. Pure: no database.
const { RANGES } = require('./bodyTape');

const SITES = ['waist', 'chest', 'arm', 'thigh', 'hips', 'neck'];
const LABELS = { waist: 'Waist', chest: 'Chest', arm: 'Upper arm', thigh: 'Thigh', hips: 'Hips', neck: 'Neck' };

// Fraction of height, per body type, in the order: lean, athletic, muscular, balanced.
const RATIO = {
  male: { chest: [0.55, 0.58, 0.60, 0.55], arm: [0.18, 0.20, 0.21, 0.18], thigh: [0.31, 0.33, 0.34, 0.32], hips: [0.52, 0.53, 0.54, 0.53], neck: [0.21, 0.22, 0.23, 0.21] },
  female: { chest: [0.53, 0.54, 0.55, 0.54], arm: [0.16, 0.17, 0.18, 0.17], thigh: [0.32, 0.33, 0.34, 0.33], hips: [0.55, 0.56, 0.57, 0.57], neck: [0.19, 0.19, 0.20, 0.19] },
};
const WAIST = { lean: 0.47, athletic: 0.47, muscular: 0.47, balanced: 0.5 };
const ORDER = ['lean', 'athletic', 'muscular', 'balanced'];
// How strongly each site follows a change in body weight: size = current * (target / now) ^ power.
const POWER = {
  lose: { waist: 1, hips: 0.6, thigh: 0.45, chest: 0.35, arm: 0.35, neck: 0.3 },
  build: { waist: 0.4, hips: 0.4, thigh: 0.7, chest: 0.6, arm: 0.8, neck: 0.4 },
};

const mean = (list) => { const x = list.filter((n) => n > 0); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
const currentOf = (m, type) => m[type] || (type === 'arm' ? mean([m.armL, m.armR]) : type === 'thigh' ? mean([m.thighL, m.thighR]) : null);
const half = (x) => Math.round(x * 2) / 2;

function targetMeasureList({ type, sex, heightCm, weightKg, targetKg, mode, measures = {}, own }) {
  const i = ORDER.indexOf(type);
  const change = targetKg > 0 && weightKg > 0 ? targetKg / weightKg : 1;
  // Height-only estimates assume a BMI of about 22; a heavier or lighter target makes every site bigger or smaller.
  const size = Math.min(1.2, Math.max(0.85, Math.sqrt((targetKg || weightKg) / (22 * ((heightCm / 100) ** 2)))));
  return SITES.map((site) => {
    const now = currentOf(measures, site);
    let predicted;
    if (now) predicted = now * change ** (POWER[mode === 'build' ? 'build' : 'lose'][site]);
    else if (site === 'waist') predicted = heightCm * WAIST[type];
    else {
      const male = RATIO.male[site][i], female = RATIO.female[site][i];
      predicted = heightCm * (sex === 'male' ? male : sex === 'female' ? female : (male + female) / 2) * size;
    }
    const [lo, hi] = RANGES[site];
    predicted = half(Math.min(hi, Math.max(lo, predicted)));
    const mine = Number(own && own[site]) || null;
    return { type: site, label: LABELS[site], current: now ? half(now) : null, predicted, target: mine || predicted, custom: !!mine };
  });
}

module.exports = { SITES, targetMeasureList };
