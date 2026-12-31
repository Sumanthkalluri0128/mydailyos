// Planned workouts, the synced gym log and the sticker album come back from a backup, once.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { restoreBackup } = require('../lib/restore');
const { featureView } = require('../lib/features');

const fake = () => {
  const rows = [];
  const match = (q) => (r) => String(r.userId) === String(q.userId);
  return { rows, collection: {
    find: (q) => ({ toArray: async () => rows.filter(match(q)) }),
    findOne: async (q) => rows.find(match(q)) || null,
    insertOne: async (d) => { rows.push({ _id: new mongoose.Types.ObjectId(), ...d }); },
    updateOne: async (q, u) => { let r = rows.find(match(q)); if (!r) rows.push(r = { ...q, seq: 0 }); r.seq = Math.max(r.seq, u.$max.seq); },
  } };
};

test('restores plans, gym log and stickers, and never doubles them', async () => {
  const models = { WorkoutPlanItem: fake(), SyncRecord: fake(), SyncCounter: fake(), Collection: fake() };
  const data = { exportedAt: 'x', user: { email: 'a@b.c' },
    workoutPlan: [{ date: '2026-12-01', kind: 'strength', title: 'Legs', status: 'done' }],   // old backup shape: no _id
    syncRecords: [{ space: 'gym', kind: 'entry', rid: 'e1', data: { date: '2026-12-01' }, updatedAt: 5, deleted: false }],
    stickerAlbum: { owned: ['a'], packsOpened: 1 } };
  const uid = new mongoose.Types.ObjectId();
  await restoreBackup(data, uid, { models });
  assert.equal(models.SyncRecord.rows.length, 0, 'dry run writes nothing');
  for (let i = 0; i < 2; i += 1) await restoreBackup(data, uid, { apply: true, models });
  for (const m of Object.values(models)) assert.equal(m.rows.length, 1);
  assert.equal(String(models.WorkoutPlanItem.rows[0].userId), String(uid));
  assert.equal(models.SyncRecord.rows[0].changedAt, 5);
  assert.equal(models.SyncRecord.rows[0].data.date, '2026-12-01');
  assert.equal(models.SyncCounter.rows[0].seq, 1);
});

test('the web menu pages are visible to a new person', () => {
  const { visible } = featureView({ counts: {} });
  for (const id of ['coach', 'wplanner', 'gymlog', 'tools']) assert.ok(visible.includes(id), id);
});
