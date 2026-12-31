import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { weeklyHeadline } from './coachText.js';

const en = JSON.parse(fs.readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8'));
const t = (k, vars = {}) => (en[k] === undefined ? k : en[k].replace(/\{(\w+)\}/g, (_, n) => vars[n] ?? ''));

test('the cut headline names the size of the cut, not the new target', () => {
  const w = { action: 'LADDER_CUT', headline: 'x', metrics: {}, apply: { type: 'pace', calorieTarget: 1880, deltaKcal: -100 } };
  assert.equal(weeklyHeadline(t, w), 'Step 3: cut 100 kcal (carbs first)');
});
