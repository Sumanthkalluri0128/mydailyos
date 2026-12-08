// Builds the Express app. Kept separate from server.js (which connects to MongoDB and listens)
// so the app can be imported by tests without a database.
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const pkg = require('./package.json');
const { securityHeaders } = require('./middleware/security');
const { rateLimit } = require('./middleware/rateLimit');
const { captureError } = require('./lib/monitoring');
const { stats } = require('./lib/serverStatsStore');
const { pingSource } = require('./lib/serverStats');
const flagRoutes = require('./routes/flagRoutes');
const telemetryRoutes = require('./routes/telemetryRoutes');

const authRoutes = require('./routes/authRoutes');
const accountRoutes = require('./routes/accountRoutes');
const profileRoutes = require('./routes/profileRoutes');
const foodRoutes = require('./routes/foodRoutes');
const foodLogRoutes = require('./routes/foodLogRoutes');
const activityRoutes = require('./routes/activityRoutes');
const trainingRoutes = require('./routes/trainingRoutes');
const templateRoutes = require('./routes/templateRoutes');
const taskRoutes = require('./routes/taskRoutes');
const habitRoutes = require('./routes/habitRoutes');
const waterRoutes = require('./routes/waterRoutes');
const weightRoutes = require('./routes/weightRoutes');
const progressRoutes = require('./routes/progressRoutes');
const healthRoutes = require('./routes/healthRoutes');
const bodyPlanRoutes = require('./routes/bodyPlanRoutes');
const fastingRoutes = require('./routes/fastingRoutes');
const savedMealRoutes = require('./routes/savedMealRoutes');
const emailRoutes = require('./routes/emailRoutes');
const mealPlanRoutes = require('./routes/mealPlanRoutes');
const planTemplateRoutes = require('./routes/planTemplateRoutes');
const foodPrefRoutes = require('./routes/foodPrefRoutes');
const recipeRoutes = require('./routes/recipeRoutes');
const tiffinRoutes = require('./routes/tiffinRoutes');
const coachRoutes = require('./routes/coachRoutes');
const medRoutes = require('./routes/medRoutes');
const wrappedRoutes = require('./routes/wrappedRoutes');
const shareRoutes = require('./routes/shareRoutes');
const importRoutes = require('./routes/importRoutes');
const goalRoutes = require('./routes/goalRoutes');
const tourRoutes = require('./routes/tourRoutes');
const adminRoutes = require('./routes/adminRoutes');
const planRoutes = require('./routes/planRoutes');
const albumRoutes = require('./routes/albumRoutes');
const assistantRoutes = require('./routes/assistantRoutes');
const { createGoogleRouter } = require('./routes/googleRoutes');


function createApp({ allowedOrigins = [] } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.allowedOrigins = allowedOrigins;       // used by the cookie CSRF check (middleware/auth.js)
  app.set('trust proxy', 1); // Render terminates TLS in front of the app; needed for correct client IPs

  app.use(securityHeaders);
  app.use(
    cors({
      origin: (origin, callback) => {
        // No Origin header = native mobile app / curl / server-to-server: always allowed.
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,                                  // lets the website send its httpOnly session cookie (only to the allowed origins above)
      exposedHeaders: ['Content-Disposition', 'RateLimit-Remaining', 'Retry-After', 'X-Refreshed-Token'],
    })
  );
  app.use(require('./lib/dates').localDateMiddleware);   // "today" = the caller's own date when the app sends X-Local-Date
  app.use(compression());
  app.use('/api/import', express.json({ limit: '4mb' })); // CSV files are bigger than normal requests
  app.use('/api/sync', express.json({ limit: '2mb' }));   // up to 500 records at a time
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => {
    stats.ping(pingSource(req.headers));
    // Which mail / Google setup is active is for the operator, not the public: it is only included when the request carries the HEALTH_DETAIL_KEY (see scripts/check-deploy.js).
    const key = String(process.env.HEALTH_DETAIL_KEY || ''); const sent = String(req.headers['x-health-key'] || '');
    const detail = key && sent.length === key.length && require('node:crypto').timingSafeEqual(Buffer.from(sent), Buffer.from(key))
      ? { mail: require('./lib/mailer').mailStatus().provider || 'not-configured', google: require('./lib/googleClient').configured() ? 'configured' : 'not-configured' } : {};
    return res.status(200).json({ success: true, status: 'healthy', service: 'FlexFit API', version: require('./package.json').version, apiLevel: require('./lib/apiLevel').API_LEVEL, features: require('./lib/apiLevel').FEATURES, db: require('mongoose').connection.readyState === 1 ? 'connected' : 'connecting', uptimeSec: Math.round(process.uptime()), timestamp: new Date().toISOString() , ...detail });
  });
  app.get('/api/version', (req, res) => res.status(200).json({ success: true, version: pkg.version, service: 'FlexFit API' }));

  // Generous global ceiling per IP; auth and export routes have their own, tighter limits.
  app.use('/api', rateLimit({ windowMs: 60_000, max: 400 }));

  app.use('/api', require('./lib/userCache').bumpOnWrite);   // any successful write forgets that person's cached summaries

  app.use('/api/auth', authRoutes);
  app.use('/api/google', createGoogleRouter({ allowedOrigins }));
  app.use('/api/account', accountRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/foods', foodRoutes);
  app.use('/api/food-logs', foodLogRoutes);
  app.use('/api/activities', activityRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/training', trainingRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/habits', habitRoutes);
  app.use('/api/water', waterRoutes);
  app.use('/api/weight', weightRoutes);
  // NOTE: '/api/health' is the uptime check above (used by Render) — measurements live under /api/health-logs.
  app.use('/api/health-logs', healthRoutes);
  app.use('/api/body-plan', bodyPlanRoutes);
  app.use('/api/fasting', fastingRoutes);
  app.use('/api/saved-meals', savedMealRoutes);
  app.use('/api/email', emailRoutes);
  app.use('/api/meal-plans/templates', planTemplateRoutes);   // before /api/meal-plans so "templates" is never read as an :id
  app.use('/api/meal-plans', mealPlanRoutes);
  app.use('/api/food-prefs', foodPrefRoutes);
  app.use('/api/recipes', recipeRoutes);
  app.use('/api/tiffin', tiffinRoutes);
  app.use('/api/coach', coachRoutes);
  app.use('/api/meds', medRoutes);
  app.use('/api/wrapped', wrappedRoutes);
  app.use('/api/share', shareRoutes);
  app.use('/api/import', importRoutes);
  app.use('/api/goals', goalRoutes);
  app.use('/api/tour', tourRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/flags', flagRoutes);
  app.use('/api/telemetry', telemetryRoutes);
  app.use('/api/plan', planRoutes);
  app.use('/api/assistant', assistantRoutes);
  app.use('/api/album', albumRoutes);
  app.use('/api/sync', require('./routes/syncRoutes'));
  app.use('/api/workout-plan', require('./routes/workoutPlanRoutes'));
  app.use('/api/lifts', require('./routes/liftRoutes'));
  app.use('/api/custom-plans', require('./routes/customPlanRoutes'));
  app.use('/api/progress', progressRoutes);
  app.use('/api/history', progressRoutes); // backward-compatible alias for older builds

  // The one public page: a private weekly summary, opened with a secret link (see routes/shareRoutes.js).
  app.get('/s/:token', shareRoutes.publicLimiter, shareRoutes.publicHandler);

  app.get('/', (req, res) => res.json({ message: 'FlexFit API is running 🚀' }));

  // Always JSON for unknown API routes (prevents "Unexpected token '<'" in the clients).
  app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'API route not found', path: req.originalUrl }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ success: false, message: 'Request body is not valid JSON' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'Request body is too large' });
    if (err && /^CORS blocked/.test(err.message || '')) return res.status(403).json({ success: false, message: 'Origin not allowed' });
    console.error('Server error:', err);
    captureError(err, { path: req.originalUrl, method: req.method });
    stats.error({ path: req.originalUrl, method: req.method, message: err && err.message });
    if (res.headersSent) return next(err);
    // Never leak internals in production.
    const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message || 'Internal server error';
    res.status(500).json({ success: false, message });
  });

  return app;
}

module.exports = { createApp };
