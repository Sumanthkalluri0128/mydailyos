require('dotenv').config();
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { initMonitoring } = require('./lib/monitoring');

initMonitoring();

const PORT = Number(process.env.PORT) || 5001;
// The local dev origin is allowed only outside production, so a deployed server never trusts a page running on someone's own machine.
const allowedOrigins = [
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5173']),
  ...(process.env.CLIENT_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean),
];

for (const name of ['MONGO_URI', 'JWT_SECRET']) {
  if (!process.env[name]) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
}

// Index builds are explicit (and marker-gated) in lib/bootSeed.js; Mongoose's automatic per-model build on connect would repeat them on every wake.
mongoose.set('autoIndex', false);
const app = createApp({ allowedOrigins });

// Cold starts matter on free hosting: start answering immediately (/api/health responds in milliseconds, so the apps' wake-up
// pings and Render's health check succeed right away) and finish the database work in the background. Requests that need the
// database simply wait for the connection (up to 30 s) instead of failing.
mongoose.set('bufferTimeoutMS', 30_000);

const { stats } = require('./lib/serverStatsStore');
const bootStart = Date.now() - Math.round(process.uptime() * 1000);
const httpServer = app.listen(PORT, '0.0.0.0', () => {
  stats.boot({ listenMs: Date.now() - bootStart, dbMs: null });
  console.log(`FlexFit server running on port ${PORT}`);
  console.log(`Allowed CORS origins: ${allowedOrigins.join(', ')}`);
  const mail = require('./lib/mailer').mailStatus();
  console.log(mail.ready ? `Mail: sending via ${mail.provider}` : 'Mail: NOT CONFIGURED — password-reset emails cannot be sent (see docs/SETUP_V5.md)');
  console.log(require('./lib/googleClient').configured() ? 'Google: sign-in enabled' : 'Google: not configured (the Continue with Google button is hidden)');
  require('./lib/keepAwake').startKeepAwake(); // stops the free instance sleeping while it is awake
});

mongoose
  .connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20_000, maxPoolSize: 10 })
  .then(() => {
    console.log('MongoDB connected');
    require('./lib/serverStatsStore').startPersisting();
    stats.boot({ listenMs: null, dbMs: Date.now() - bootStart });
    // Everything below runs in the background; none of it blocks requests.
    // One cheap marker check per job; the bulk work runs only when the catalogue / index definitions changed since the last
    // successful run (lib/bootSeed.js). SEED_FOODS / SEED_ACTIVITIES = 'false' still switch seeding off; BOOT_FORCE=true re-runs all.
    const boot = require('./lib/bootSeed');
    const t0 = Date.now();
    boot.runBootWork({
      store: boot.markerStore(mongoose.connection.db),
      models: Object.values(mongoose.models),
      seedFoods: () => require('./lib/foodCatalogue').seedFoods(),
      seedActivities: () => require('./lib/activityCatalogue').seedActivities(),
      foodRows: () => require('./lib/foodCatalogue').CATALOGUE,
      activityRows: () => require('./lib/activityCatalogue').ACTIVITIES,
      env: process.env,
      log: console.log,
      warn: (m) => console.warn(m),
    }).then((r) => console.log(`Boot work: indexes ${r.indexes}, foods ${r.foods}, exercises ${r.activities} (${Date.now() - t0} ms)`))
      .catch((e) => console.warn('Boot work warning:', e.message))
      .then(() => require('./lib/migrateCompanions').migrateCompanions())
      .then((m) => { if (m.collections || m.coaches) console.log(`Companions migrated: ${m.collections} sticker collections, ${m.coaches} coach choices`); })
      .catch((e) => console.warn('Companion migration warning:', e.message));
    // Opt-in weekly emails (Monday, UTC) and weekly backup emails (Sunday, UTC): checked hourly, once per person per week. Hosts that sleep can use
    // `npm run send-weekly` / `npm run send-backups` as cron jobs instead. With more than one server instance every instance runs these timers; a short
    // shared lease per job (lib/schedulers.js) means only one instance does the work per tick, so nobody is emailed twice.
    require('./lib/schedulers').startSchedulers({
      mongoose,
      jobs: {
        weekly: () => require('./lib/weeklyDigest').sendWeeklyDigests().then((r) => r.sent && console.log(`Weekly emails sent: ${r.sent}`)),
        backup: () => require('./lib/backupEmail').sendWeeklyBackups({ exportFiles: require('./routes/accountRoutes').buildExportFiles }).then((r) => r.sent && console.log(`Backup emails sent: ${r.sent}`)),
      },
    });
  })
  .catch((error) => {
    console.error('MongoDB connection failed:', error);
    process.exit(1);
  });

// ---------------------------------------------------------------- shutting down
// A deploy sends SIGTERM. Stop taking new connections, let requests already running finish (up to 25 s), save the stats, close the database, then exit,
// so a deploy no longer cuts people off in the middle of a save. A second signal, or the 25 s limit, ends it at once.
let shuttingDown = false;
function shutdown(reason, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Shutting down (${reason})...`);
  const force = setTimeout(() => { console.error('Shutdown took too long; exiting now.'); process.exit(code || 1); }, 25_000);
  force.unref();
  httpServer.close(async () => {
    try { await require('./lib/serverStatsStore').save(); } catch { /* stats are best effort */ }
    try { await mongoose.disconnect(); } catch { /* closing anyway */ }
    process.exit(code);
  });
  if (httpServer.closeIdleConnections) httpServer.closeIdleConnections();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
// A promise nobody handled is logged (and reported) but does not take the server down; a truly uncaught error leaves the process in an unknown state,
// so it is logged and the server restarts cleanly through the same orderly shutdown.
process.on('unhandledRejection', (reason) => { console.error('Unhandled promise rejection:', reason && reason.stack ? reason.stack : reason); try { require('./lib/monitoring').captureError(reason instanceof Error ? reason : new Error(String(reason)), { where: 'unhandledRejection' }); } catch { /* reporting is best effort */ } });
process.on('uncaughtException', (err) => { console.error('Uncaught exception:', err && err.stack ? err.stack : err); shutdown('uncaughtException', 1); });
