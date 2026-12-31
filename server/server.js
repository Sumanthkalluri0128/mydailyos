require('dotenv').config();
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { initMonitoring } = require('./lib/monitoring');

initMonitoring();

const PORT = Number(process.env.PORT) || 5001;
const allowedOrigins = [
  'http://localhost:5173',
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
app.listen(PORT, '0.0.0.0', () => {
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
    // One-time merge of the old plan.targetKg / plan.paceKg copies into goals. A no-op once every profile is done.
    require('./lib/weightGoal').migrateWeightGoals({ Profile: require('./models/Profile'), CoachState: require('./models/CoachState') })
      .then((n) => n && console.log(`Goal weight merge: ${n} profile(s)`))
      .catch((e) => console.warn('Goal weight merge warning:', e.message));
    require('./lib/dietPref').backfillDietPref()
      .then((n) => n && console.log(`Diet copied to profiles: ${n}`))
      .catch((e) => console.warn('Diet copy warning:', e.message));
    require('./lib/healthFlags').backfillHealthFlags()
      .then((n) => n && console.log(`Health flags copied to profiles: ${n}`))
      .catch((e) => console.warn('Health flag copy warning:', e.message));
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
      .catch((e) => console.warn('Boot work warning:', e.message));
    // Opt-in weekly emails: checked hourly, sent once per week (Monday, UTC). Hosts that sleep can use `npm run send-weekly` as a cron job instead.
    if (process.env.WEEKLY_EMAIL_SCHEDULER !== 'false') {
      const tick = () => { if (new Date().getUTCDay() === 1) require('./lib/weeklyDigest').sendWeeklyDigests().then((r) => r.sent && console.log(`Weekly emails sent: ${r.sent}`)).catch((e) => console.warn('Weekly email warning:', e.message)); };
      setInterval(tick, 60 * 60_000).unref();
      setTimeout(tick, 30_000).unref();
    }
    // Opt-in weekly backup email (data export attached): Sunday, UTC, once per person per week. Cron alternative: `npm run send-backups`.
    if (process.env.BACKUP_EMAIL_SCHEDULER !== 'false') {
      const tickBackup = () => { if (new Date().getUTCDay() === 0) require('./lib/backupEmail').sendWeeklyBackups({ exportFiles: require('./routes/accountRoutes').buildExportFiles }).then((r) => r.sent && console.log(`Backup emails sent: ${r.sent}`)).catch((e) => console.warn('Backup email warning:', e.message)); };
      setInterval(tickBackup, 60 * 60_000).unref();
      setTimeout(tickBackup, 45_000).unref();
    }
  })
  .catch((error) => {
    console.error('MongoDB connection failed:', error);
    process.exit(1);
  });
