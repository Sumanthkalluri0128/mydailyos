const test = require('node:test');
const assert = require('node:assert');
const { chooseMessage, messageStatus } = require('../lib/dailyMessage');
const today = '2026-12-31';
const decision = { id: 'd1', action: 'LADDER_STEPS', headline: 'More steps', apply: { type: 'steps', stepsTarget: 8000 }, applied: false };

test('priority: plan change, then training, then logging, then steady', () => {
  const all = { today, trainingDay: true, loggedFood: false };
  assert.equal(chooseMessage({ ...all, decision }).mode, 'pending');
  assert.equal(chooseMessage({ ...all, autoUndo: { date: today, action: 'x', change: 'c', auto: true } }).mode, 'made');
  assert.equal(chooseMessage({ ...all, autoUndo: { date: '2026-12-30', action: 'x' } }).kind, 'train');
  assert.equal(chooseMessage({ today, loggedFood: false }).kind, 'log');
  assert.equal(chooseMessage({ today, loggedFood: true }).kind, 'steady');
});

test('done states never replace the message', () => {
  const train = chooseMessage({ today, trainingDay: true });
  assert.equal(messageStatus(train, { trained: false }).done, false);
  assert.equal(messageStatus(train, { trained: true }).how, 'trained');
  assert.equal(messageStatus({ ...train, done: true, how: 'trained' }, { trained: false }).how, 'trained');
  const plan = chooseMessage({ today, decision });
  assert.equal(messageStatus(plan, { decision }).done, false);
  assert.equal(messageStatus(plan, { decision: { ...decision, id: 'd2' } }).how, 'expired');
  assert.deepEqual(messageStatus(plan, { decision: { ...decision, applied: true }, autoUndo: { date: today, action: decision.action } }), { done: true, how: 'approved', canUndo: true });
  assert.equal(messageStatus(plan, { changelog: [{ action: decision.action, date: today, undone: true }] }).how, 'undone');
});
