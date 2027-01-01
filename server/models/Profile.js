const mongoose = require('mongoose');
const { weightInRange } = require('./weightValidator');

const schema = new mongoose.Schema(
  {
    companionsStartOff: { type: Boolean },     // set only at sign-up (flag "daily-message"): companions start off for new people
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true, unique: true },
    name: { type: String, default: '', trim: true, maxlength: 100 },
    age: { type: Number, min: 1, max: 120, default: null },
    // "YYYY-MM-DD". When set, age is worked out from it (energy.ageNow) and `age` only mirrors it.
    dateOfBirth: { type: String, default: '', match: /^(\d{4}-\d{2}-\d{2})?$/ },
    sex: { type: String, enum: ['male', 'female', 'other', ''], default: '' },
    heightCm: { type: Number, min: 50, max: 250, default: null },
    currentWeightKg: { type: Number, validate: weightInRange('currentWeightKg'), default: null },
    activityLevel: {
      type: String,
      enum: ['sedentary', 'light', 'moderate', 'very_active', 'extra_active'],
      default: 'moderate',
    },
    // 'auto' (default): the calorie target's activity level follows your recent days (lib/dailyCoach.js: it moves only after 2 days in a row
    // agree). 'manual': always the level you chose above. `autoActivity` is the stored automatic reading, refreshed once a day.
    activityMode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
    autoActivity: { type: mongoose.Schema.Types.Mixed, default: null },
    // What the food log and the weight trend say you really burn: { ratio (measured / formula), kcal, confidence, asOf, loggedDays, weighIns }.
    // Refreshed daily by lib/measuredMaintenance.js; energy.expectedEnergy blends it into maintenance. null = not enough data yet.
    measuredTdee: { type: mongoose.Schema.Types.Mixed, default: null },
    // The first day the person used the "Day complete" tick ('' = never). From then on an unticked day is not complete (lib/completeDay.js).
    dayTickSince: { type: String, default: '' },
    // When the current fat-loss plan started (lib/dietStart.js). null = not recorded.
    dietStartedOn: { type: String, default: null },
    // "Fresh start": the reset day (the client's `today`, YYYY-MM-DD). Logs before it stay in the database and in History/Export, but every
    // analysis ignores them (lib/analysisWindow.js). '' = never reset.
    analysisFrom: { type: String, default: '', match: /^(\d{4}-\d{2}-\d{2})?$/ },
    // The day `age` was saved (YYYY-MM-DD). Age then advances by itself every year (energy.ageNow).
    ageSetAt: { type: String, default: '' },
    goals: {
      calorieTarget: { type: Number, min: 1, default: 1800 },
      // 'auto' = calculated from body, goal and pace (the saved calorieTarget just mirrors it); 'manual' = the number the person typed.
      // The safe minimum calories (null = 1,500 men / 1,200 others). Every engine reads it through energy.calorieFloorOf.
      calorieFloor: { type: Number, min: 1000, max: 3000, default: null },
      calorieMode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
      // null = automatic (from weight, goal and body type). A number is the person's own choice and wins everywhere.
      proteinTarget: { type: Number, min: 1, default: null },
      waterTargetMl: { type: Number, min: 1, default: 3000 },
      stepsTarget: { type: Number, min: 1, default: 10000 },
      exerciseMinutesTarget: { type: Number, min: 1, default: 30 },
      targetWeightKg: { type: Number, validate: weightInRange('goals.targetWeightKg'), default: null },
      // Which way the target was meant to go when it was set (energy.targetDirectionOf).
      targetDirection: { type: String, enum: ['', 'lose', 'gain'], default: '' },
      // How fast to move toward the target weight, in kg per week (drives the calorie target).
      // The body the person is aiming for (chosen in the app). Drives protein/fat targets and the Body plan. '' = not chosen yet.
      bodyType: { type: String, enum: ['', 'lean', 'athletic', 'muscular', 'balanced'], default: '' },
      // 'lean' (lose fat) or 'bulk' (gain muscle), chosen at sign-up or in the Body plan. '' = let the plan decide from body fat.
      phase: { type: String, enum: ['', 'lean', 'bulk'], default: '' },
      // The person's own goal weight and tape targets (cm). null = the plan's estimate is used.
      customTargetWeightKg: { type: Number, validate: weightInRange('goals.customTargetWeightKg'), default: null },
      targetMeasures: { type: mongoose.Schema.Types.Mixed, default: null },
      // The day the person first saved a Body plan (YYYY-MM-DD). The adaptive plan counts weeks from here, so days before it are never "not done".
      bodyPlanStartedOn: { type: String, default: '' },
      // Build mode (saved by the Body plan): maintenance plus a surplus, with no goal weight (energy.isBuilding).
      buildMode: { type: Boolean, default: false },
      weeklyPaceKg: { type: Number, min: 0.1, max: 1, default: 0.5 },
      // 'safe' (default, autopilot) = small changes inside the safe limits are applied for you, with a one-tap undo. 'off' = every weekly change needs a tap.
      coachAuto: { type: String, enum: ['off', 'safe'], default: 'safe' },
      // true once the person has touched the auto-adjust switch themselves. Until then autopilot is ON (lib/coachHub.effectiveAuto).
      coachAutoChosen: { type: Boolean, default: false },
    },
    // How the person trains (asked on the Body plan screen). Drives the weekly program: where, level, days, time, home equipment,
    // anything that hurts, and muscles to bring up. Empty = not chosen yet, the plan uses sensible defaults and says so.
    training: {
      place: { type: String, enum: ['gym', 'home', 'both', ''], default: '' },
      level: { type: String, enum: ['beginner', 'intermediate', 'advanced', ''], default: '' },
      days: { type: Number, min: 2, max: 7, default: null },
      weekdays: { type: [{ type: Number, min: 0, max: 6 }], default: [] }, // gym days: 0 = Monday ... 6 = Sunday
      minutes: { type: Number, min: 20, max: 120, default: null },
      equipment: { type: [{ type: String, enum: ['dumbbells', 'bands', 'bench', 'pullupbar', 'kettlebell'] }], default: [] },
      limits: { type: [{ type: String, enum: ['knee', 'back', 'shoulder', 'wrist', 'elbow', 'heart'] }], default: [] },
      focus: { type: [{ type: String, enum: ['glutes', 'shoulders', 'arms', 'chest', 'back', 'legs', 'core'] }], default: [] },
    },
    // Weighing scales ("machines"). A weigh-in keeps what its scale showed; analysis uses reading - offsetKg (lib/weightScales.js).
    // offsetKg = how much higher this scale reads than the reference scale. mode 'auto' learns it from same-day pairs (learnedKg, samples), 'manual' = typed.
    weightScales: {
      type: [new mongoose.Schema({
        id: { type: String, required: true, maxlength: 40 },
        name: { type: String, default: 'Scale', trim: true, maxlength: 40 },
        mode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
        offsetKg: { type: Number, default: 0, min: -50, max: 50 },
        learnedKg: { type: Number, default: null },
        samples: { type: Number, default: 0 },
      }, { _id: false })],
      default: [],
    },
    referenceScaleId: { type: String, default: '', maxlength: 40 },
    // Display preferences only — every value is stored metric.
    units: {
      weight: { type: String, enum: ['kg', 'lb'], default: 'kg' },
      energy: { type: String, enum: ['kcal', 'kJ'], default: 'kcal' },
      volume: { type: String, enum: ['ml', 'oz'], default: 'ml' },
    },
    // Optional emails. Off by default; `lastWeeklyEmail` is the Monday (YYYY-MM-DD) of the last week already sent, so it is never sent twice.
    notify: {
      weeklyEmail: { type: Boolean, default: false },
      lastWeeklyEmail: { type: String, default: '' },
      // Weekly backup email with the data export attached. Off by default; `lastBackupEmail` = Monday of the last week sent.
      backupEmail: { type: Boolean, default: false },
      lastBackupEmail: { type: String, default: '' },
    },
    // The north-star plan ("lose 6 kg by March"): everything else (focus habits, rewards, events, maintenance breaks) hangs under it.
    plan: {
      active: { type: Boolean, default: false },
      startKg: { type: Number, default: null },
      startDate: { type: String, default: '' },
      byDate: { type: String, default: '' },
      focus: { type: [String], default: [] }, // three weekly focus habit ids (see lib/northStar HABITS)
      // Rewards the person chose for themselves ("new shoes at 3 kg lost"). Never food.
      rewards: {
        type: [{ _id: false, id: { type: String, required: true }, atKg: { type: Number, required: true, min: 0.1, max: 200 }, text: { type: String, required: true, maxlength: 80 }, claimedAt: { type: String, default: '' } }],
        default: [],
      },
      // Event mode: Diwali, a wedding, a trip.
      events: {
        type: [{ _id: false, id: { type: String, required: true }, title: { type: String, required: true, maxlength: 60 }, startDate: { type: String, required: true }, endDate: { type: String, required: true } }],
        default: [],
      },
      // Maintenance break: while on, the calorie target is held at maintenance (we remember the previous mode to restore it).
      breakUntil: { type: String, default: '' },
      breakPrev: { mode: { type: String, default: '' }, target: { type: Number, default: null } },
      lastBreakEnd: { type: String, default: '' },
    },
    // Section B: highest XP ever shown (so the level never drops), when each badge family was first earned, and a short history of target changes.
    journey: {
      xpFloor: { type: Number, default: 0 },
      earnedAt: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    targetHistory: {
      type: [{ _id: false, date: String, key: String, label: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed, reason: { type: String, default: '' } }],
      default: [],
    },
    // App tour progress (see lib/tourState.js): only short ids, so it is safe to export and delete with the account.
    tour: { type: Object, default: {} },
    // Health answers that change calorie safety (energy.safetyReasons), copied from Food Preferences so every engine and the offline apps
    // see them. Missing = not copied yet (lib/healthFlags.js).
    healthFlags: { type: [String], default: undefined },
    // The Food Preferences diet, copied for the same reason (energy.js caps vegetarian protein). Missing = not copied yet (lib/dietPref.js).
    dietPref: { type: String, default: undefined },
    // Safety layer. hideNumbers hides weights and calorie counts in the apps (the plan still works).
    safety: { hideNumbers: { type: Boolean, default: false } },
    // Existing accounts default to true so they are never pushed through first-run onboarding;
    // signup creates the profile with onboarded:false explicitly.
    onboarded: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Profile', schema);
