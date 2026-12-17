// Saving one body reading (a tape measurement or body fat) in the ONE store, the HealthLog collection.
//   * One reading per person, type and day: saving again the same day UPDATES it instead of adding a second row.
//   * An older reading never overwrites a newer one (a phone that was offline sends its queue late): compared by measuredAt.
//   * onlyIfMissing (the one-time Gym log migration): never touches an existing value; it only adds what is missing.
//   * Safe to repeat: the row gets a fixed clientId, so two requests racing for the same day cannot both insert.
// Older rows may hold several entries for one day (from before this change): the newest is the one updated and read; the others are left alone.
const tapeId = (type, date) => `tape:${type}:${date}`;

async function saveBodyReading(Model, userId, r) {
  const filter = { userId, type: r.type, date: r.date };
  const inAt = r.measuredAt instanceof Date ? r.measuredAt.getTime() : Number(r.measuredAt) || 0;
  const doc = { type: r.type, date: r.date, value: r.value, value2: null, source: r.source, time: r.time, notes: r.notes, measuredAt: new Date(inAt) };
  const clientId = r.onlyIfMissing && typeof r.clientId === 'string' && r.clientId.startsWith('gymtape:') ? r.clientId : tapeId(r.type, r.date);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await Model.findOne(filter).sort({ createdAt: -1 }).lean();
    if (existing) {
      if (r.onlyIfMissing) return { status: 200, log: existing, kept: 'existing', differs: Number(existing.value) !== Number(r.value) };
      const exAt = existing.measuredAt ? new Date(existing.measuredAt).getTime() : 0;   // older rows have no stamp: they never block by time
      if (exAt && inAt && inAt < exAt) return { status: 200, log: existing, kept: 'older' };
      const log = await Model.findOneAndUpdate({ _id: existing._id, userId }, { $set: doc }, { new: true });
      return { status: 200, log, updated: true };
    }
    try {
      const log = await Model.create({ ...doc, userId, clientId });
      return { status: 201, log, created: true };
    } catch (e) {
      if (!(e && e.code === 11000)) throw e;   // lost a race for the same day (or the same migration id): look again and update / keep
    }
  }
  return null;
}

module.exports = { saveBodyReading, tapeId };
