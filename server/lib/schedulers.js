// The recurring jobs (weekly summary emails on Monday UTC, weekly backup emails on Sunday UTC), wired so that with SEVERAL server instances
// only one of them does the work per tick. Each job takes a short lease (one MongoDB document per job, the same CoachLock mechanism the
// coach uses); an instance that finds the lease taken skips this tick. Pure wiring: the jobs, the clock and the timings are injected, so the
// behaviour is tested with real processes against one real MongoDB (test/multiInstance.integration.test.js).
const { withLease, makeMongoStore } = require('./dbLock');

const JOB_KEYS = { weekly: '000000000000000000000a01', backup: '000000000000000000000a02' };
const LEASE_MS = 10 * 60_000;

function startSchedulers({
  mongoose, CoachLock = require('../models/CoachLock'), jobs, env = process.env, now = () => new Date(), log = console,
  intervalMs = 60 * 60_000,
  firstTickMs = { weekly: 30_000, backup: 45_000 },
  days = { weekly: 1, backup: 0 },        // UTC weekday a job may run on (1 = Monday, 0 = Sunday); null = any day (tests)
  leaseMs = LEASE_MS,
} = {}) {
  const timers = [];
  const store = makeMongoStore(CoachLock);
  const singleInstance = (name, work) => withLease(store, new mongoose.Types.ObjectId(JOB_KEYS[name]), work, { waitMs: 0, ttlMs: leaseMs })
    .catch((e) => { if (!e || e.code !== 'LOCK_BUSY') log.warn(`${name} job warning:`, e && e.message); });
  const ticks = {};
  const add = (name, enabledVar) => {
    if (!jobs[name] || env[enabledVar] === 'false') return;
    ticks[name] = () => (days && days[name] != null && now().getUTCDay() !== days[name] ? Promise.resolve() : singleInstance(name, jobs[name]));
    const every = setInterval(ticks[name], intervalMs); const first = setTimeout(ticks[name], firstTickMs[name]);
    every.unref(); first.unref(); timers.push(every, first);
  };
  add('weekly', 'WEEKLY_EMAIL_SCHEDULER');
  add('backup', 'BACKUP_EMAIL_SCHEDULER');
  return { ticks, stop: () => timers.forEach((t) => { clearInterval(t); clearTimeout(t); }) };
}

module.exports = { startSchedulers, JOB_KEYS, LEASE_MS };
