// A stand-in for "one server instance" for the multi-instance test: connects to the shared MongoDB, wires lib/schedulers.js with a stub job
// (the real wiring, a fake job), and runs the weekly tick at the exact moment it is told to, so two processes tick together.
//   env: MONGO_URI, TICK_AT (ms since epoch; comma-separated for several ticks), JOB_MS (how long the job takes), EXIT_AT (ms since epoch)
const mongoose = require('mongoose');
const { startSchedulers } = require('../../lib/schedulers');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const runs = mongoose.connection.collection('jobruns');
  const jobMs = Number(process.env.JOB_MS || 1000);
  const { ticks } = startSchedulers({
    mongoose, env: { BACKUP_EMAIL_SCHEDULER: 'false' }, days: null, intervalMs: 24 * 3600_000, firstTickMs: { weekly: 24 * 3600_000, backup: 24 * 3600_000 },
    jobs: { weekly: async () => { const r = await runs.insertOne({ pid: process.pid, startedAt: Date.now() }); await new Promise((z) => setTimeout(z, jobMs)); await runs.updateOne({ _id: r.insertedId }, { $set: { finishedAt: Date.now() } }); } },
  });
  for (const at of String(process.env.TICK_AT).split(',').map(Number)) setTimeout(() => { ticks.weekly(); }, Math.max(0, at - Date.now()));
  console.log('READY');
  setTimeout(async () => { await mongoose.disconnect(); process.exit(0); }, Math.max(0, Number(process.env.EXIT_AT) - Date.now()));
})().catch((e) => { console.error(e); process.exit(1); });
