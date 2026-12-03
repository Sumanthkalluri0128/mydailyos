// Boot-time database work, done only when something changed.
//
// Before: every wake of the (free, sleeping) server ran ~1,000 food upserts, ~66 exercise upserts (+ up to 66 muscle fix-ups) and
// createIndexes() on every model, competing with the first real requests.
// Now: one tiny read of a marker per job. A marker holds a fingerprint (hash) of what the job last finished with. Same fingerprint ->
// nothing to do. The marker is written only AFTER the job succeeded, so a failed or interrupted job simply runs again next boot.
//
//   foods       fingerprint of the catalogue rows   (SEED_FOODS=false still switches it off entirely)
//   activities  fingerprint of the exercise list    (SEED_ACTIVITIES=false still switches it off entirely)
//   indexes     fingerprint of every model's index definitions + collection name (the idempotency unique indexes are part of it,
//               so adding/changing one re-runs createIndexes; nothing is ever dropped)
//
// BOOT_FORCE=true ignores the markers for one boot (e.g. after someone deleted catalogue rows by hand or dropped an index in Atlas).
// Everything is injected (store, models, seeders), so it is unit tested without a database.
const crypto = require('crypto');

const MARKERS = 'boot_markers';

const fingerprint = (value) => crypto.createHash('sha1').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 16);

/** Marker store over a native collection (not a Mongoose model, so it has no schema/index work of its own). */
function markerStore(db) {
  const col = () => db.collection(MARKERS);
  return {
    async get(id) { const d = await col().findOne({ _id: id }); return d ? d.fp : null; },
    async set(id, fp) { await col().updateOne({ _id: id }, { $set: { fp, at: new Date() } }, { upsert: true }); },
  };
}

/** Stable text for one model's index set. Order-independent. */
function indexSignature(Model) {
  const defs = Model.schema.indexes().map(([spec, opts]) => JSON.stringify([spec, opts || {}])).sort();
  return `${Model.collection.name}|${defs.join(';')}`;
}
const indexFingerprint = (models) => fingerprint(models.map(indexSignature).sort().join('\n'));

/** Run `work` only when the stored marker differs from `fp` (or force). Returns { skipped, result }. */
async function gated({ store, id, fp, force = false, work }) {
  if (!force) {
    let seen = null;
    try { seen = await store.get(id); } catch { /* an unreadable marker means "do the work", never "skip" */ }
    if (seen === fp) return { skipped: true, result: null };
  }
  const result = await work();
  try { await store.set(id, fp); } catch { /* next boot just repeats the (idempotent) work */ }
  return { skipped: false, result };
}

/**
 * Whole boot job. `env` is process.env; `log`/`warn` are console-like.
 * Returns a summary { foods, activities, indexes } of 'skipped' | 'ran' | 'off' | 'failed' (used by the timing note and tests).
 */
async function runBootWork({ store, models, seedFoods, seedActivities, foodRows, activityRows, env = process.env, log = () => {}, warn = () => {} }) {
  const force = String(env.BOOT_FORCE || '').toLowerCase() === 'true';
  const out = { foods: 'off', activities: 'off', indexes: 'off' };

  const jobs = [];
  jobs.push((async () => {
    try {
      const r = await gated({
        store, id: 'indexes', fp: indexFingerprint(models), force,
        work: () => Promise.all(models.map((M) => M.createIndexes().catch((e) => warn(`Index warning (${M.modelName}): ${e.message}`)))),
      });
      out.indexes = r.skipped ? 'skipped' : 'ran';
    } catch (e) { out.indexes = 'failed'; warn(`Index check warning: ${e.message}`); }
  })());

  if (env.SEED_FOODS !== 'false') {
    jobs.push((async () => {
      try {
        const r = await gated({ store, id: 'foods', fp: fingerprint(foodRows()), force, work: () => seedFoods() });
        out.foods = r.skipped ? 'skipped' : 'ran';
        if (r.result && r.result.added) log(`Seeded ${r.result.added} catalogue foods`);
      } catch (e) { out.foods = 'failed'; warn(`Food seed warning: ${e.message}`); }
    })());
  }
  if (env.SEED_ACTIVITIES !== 'false') {
    jobs.push((async () => {
      try {
        const r = await gated({ store, id: 'activities', fp: fingerprint(activityRows()), force, work: () => seedActivities() });
        out.activities = r.skipped ? 'skipped' : 'ran';
        if (r.result && r.result.added) log(`Seeded ${r.result.added} exercises`);
      } catch (e) { out.activities = 'failed'; warn(`Exercise seed warning: ${e.message}`); }
    })());
  }
  await Promise.all(jobs);
  return out;
}

module.exports = { fingerprint, markerStore, indexSignature, indexFingerprint, gated, runBootWork, MARKERS };
