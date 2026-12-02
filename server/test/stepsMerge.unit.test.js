const test = require('node:test');
const assert = require('node:assert/strict');
const { decideSteps, cleanMeasuredAt } = require('../lib/stepsMerge');
const T = (s) => new Date(Date.parse('2026-12-01T10:00:00Z') + s * 1000);

test('web typed 8000, then a stale phone reading of 3000 arrives: the typed number stays', () => {
  const saved = { value: 8000, source: 'manual', measuredAt: T(0) };
  assert.deepEqual(decideSteps(saved, { value: 3000, source: 'device', measuredAt: T(60) }), { write: false, reason: 'manual' });
  assert.equal(decideSteps(saved, { value: 8000, source: 'device', measuredAt: T(60) }).write, false);
});
test('the phone adopted the typed 8000 and counted 450 more: its 8450 is accepted (on top of the correction)', () => {
  const d = decideSteps({ value: 8000, source: 'manual', measuredAt: T(0) }, { value: 8450, source: 'device', measuredAt: T(600) });
  assert.equal(d.write, true); assert.equal(d.value, 8450); assert.equal(d.source, 'device');
});
test('an old queued reading arriving after a newer one is ignored', () => {
  const saved = { value: 6200, source: 'device', measuredAt: T(600) };
  assert.deepEqual(decideSteps(saved, { value: 4100, source: 'device', measuredAt: T(100) }), { write: false, reason: 'older' });
  assert.deepEqual(decideSteps(saved, { value: 100, source: 'manual', measuredAt: T(100) }), { write: false, reason: 'older' });
});
test('device over device keeps the larger number; a counter reset (lower, newer) does not shrink the day', () => {
  const d = decideSteps({ value: 6200, source: 'device', measuredAt: T(0) }, { value: 300, source: 'device', measuredAt: T(900) });
  assert.equal(d.write, true); assert.equal(d.value, 6200);
  assert.equal(decideSteps({ value: 6200, source: 'device', measuredAt: T(0) }, { value: 7000, source: 'device', measuredAt: T(900) }).value, 7000);
});
test('a newer typed correction may go down, and wins over a device row', () => {
  const d = decideSteps({ value: 9000, source: 'device', measuredAt: T(0) }, { value: 7000, source: 'manual', measuredAt: T(60) });
  assert.equal(d.value, 7000); assert.equal(d.source, 'manual');
});
test('no row yet, and rows from before the timestamp existed, never block', () => {
  assert.equal(decideSteps(null, { value: 5, source: 'device', measuredAt: T(0) }).write, true);
  assert.equal(decideSteps({ value: 100, source: 'device' }, { value: 50, source: 'device', measuredAt: T(0) }).value, 100);
  assert.equal(decideSteps({ value: 100, source: 'manual' }, { value: 50, source: 'manual', measuredAt: T(0) }).value, 50);
});
test('cleanMeasuredAt: bad / missing -> now, future -> now', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  assert.equal(cleanMeasuredAt(undefined, now), now); assert.equal(cleanMeasuredAt('junk', now), now);
  assert.equal(cleanMeasuredAt('2030-01-01T00:00:00Z', now), now);
  assert.equal(cleanMeasuredAt('2026-12-01T09:00:00Z', now), Date.parse('2026-12-01T09:00:00Z'));
});
