# v88: "Fresh start"

Reset what is *derived* (analysis, predictions, targets, plan, coach, XP, badges, streaks) from a chosen day on. **No log is changed or deleted.**

## How it works
- `Profile.analysisFrom` (YYYY-MM-DD, default '') = the reset day (the client's `today`). It never moves backwards.
- `server/lib/analysisWindow.js` is the one place that knows the cutoff: `clampFrom(profile, from)`, pure `isBefore(profile, date)`, plus `clampRange`, `clampFilter`, `keepRows`, `windowFor(uid)`, `weightsFor`, `foodDatesFor` (all built on the same rule).
- `POST /api/account/fresh-start { today, confirm:true }` (auth, rate limited 10/hour, validated body, 400 without `confirm:true`) runs `lib/freshStart.js` as one idempotent operation:
  - Profile: `analysisFrom`, plan back to inactive, goal fields (`targetWeightKg`, `weeklyPaceKg` 0.5, `proteinTarget`, `calorieMode` auto, `bodyPlanStartedOn`, `bodyType`), `measuredTdee`, `autoActivity`, `journey`, `targetHistory`, scale `learnedKg`/`samples`; `currentWeightKg` refreshed from the latest weigh-in. Everything else on the profile is kept.
  - CoachState: weekly, daily, exp, expHistory, learn, changelog, autoUndo, gymToday, rough, roughDates, event, dietBreak, treat entries reset; tone, gentle, seenFeatures, showAll, cycle and the treat allowance kept.
  - Goals: `Goal.archivedAt` set (kept, exported); goal list, goal count and journey skip archived goals.
  - Deleted: WorkoutPlanItem (dated >= today, not already done), MealPlan (dated >= today, `logged:false`), TrainingProgram.
  - Then `refreshStoredTarget`, `markDailyDirty`, `userCache.bump` (so `/api/sync/version` moves and the other device refreshes). Returns counts reset / kept.
- Phone: Profile tab > Your data > "Fresh start" row + confirm dialog; clears only the `CACHE_PREFIX` saved copies (`clearSavedReads`, new in `utils/offline.ts`; the write queue and id map are untouched), then resets stepStore, widget and the remembered water goal, refreshes the profile.
- Web: DataControls "Fresh start" box; clears saved reads (`clearSavedReads`, new in `offline/offlineApi.js`) and the dashboard copy, fires `ff:refresh`. ConfirmHost now shows line breaks.

## Analysis paths now clamped to `analysisFrom`
planData `loadCore` (history, weigh-ins, sleep, strength days) and so trend / score / outcomes / patterns / what-if / over-days / goal-range / hub / body / readiness; measuredMaintenance (35-day window and `measuredFrom`); dailyCoachData (`refreshAutoActivity`, `loadDaily`); weeklyDigest (week bundle, plateau, estimate); coachRoutes (context, rough-kept, weekly inputs incl. BodyPlanSession / lifts / readiness / tape, quick signals, hub and body meal and tape reads, next, weight-jump, sleep-eating); bodyPlanRoutes GET (sessions, workouts, weigh-ins, readiness, and `startedOn` lifted to the reset day, so phase and week counting start there); progress routes (streaks, achievements, coach, micro weekly); journeyData and simpleData (XP, level, streaks, outcomes, badges; the reset day replaces the 400 / 800-day lookback, which stays as an upper bound for people who never reset); `lifetimeTotals(uid, profile)`; profile views (recent weights); wrapped; weekly share stats; lift summary (not the lifts list); assistant snapshot meals; micro nutrient weeks.
- Weight anchor: weigh-ins before the reset day are never measurements. `buildHistory` is unchanged, so it still carries the last older weight forward as a start value with `weighIn:false`.
- After a reset the first badge earned is stamped with its real day (the "first run" back-dating no longer applies when `analysisFrom` is set).

## Not clamped, and why
History, Day, Gym log, lifts list, weight list and chart, measurement chart, Export and the PDF report (stored data the person asked to see); `steps.js` (weight of one date, only to turn steps into calories); meal-plan home budgets and food fit check (budget for one day); latest tape measurements used to build a body plan (a current reading, not a window); feature-unlock counters on Home (UI gating).

## Files touched
server: `lib/analysisWindow.js` (new), `lib/freshStart.js` (new), `models/Profile.js`, `models/Goal.js`, `lib/planData.js`, `measuredMaintenance.js`, `dailyCoachData.js`, `weeklyDigest.js`, `journeyData.js`, `simpleData.js`, `progress.js`, `microData.js`, `profileLoad.js`, `routes/accountRoutes.js`, `coachRoutes.js`, `planRoutes.js`, `bodyPlanRoutes.js`, `progressRoutes.js`, `profileRoutes.js`, `goalRoutes.js`, `wrappedRoutes.js`, `liftRoutes.js`, `shareRoutes.js`, `assistantRoutes.js`; tests `analysisWindow.unit`, `freshStart.unit`, `freshStart.integration`.
web: `components/DataControls.jsx`, `ConfirmHost.jsx`, `offline/offlineApi.js`, `utils/freshStart.js`, `freshStartText.js`, `freshStart.test.js`.
phone: `app/(tabs)/profile.tsx`, `utils/offline.ts`, `notifications.ts`, `freshStart.ts`, `freshStartText.ts`, `utils/__tests__/freshStart.test.ts`.

## Test results (read this)
This build sandbox cannot download `mongod`, so **no Mongo-backed test ran here**: 105 pre-existing server tests fail identically before and after, and the new `freshStart.integration.test.js` (5 tests: row counts, History/Export, old-logs-equal-no-old-logs, backfill, calm screens, idempotence, other user, 400) is written but **has not been run**. Please run it on a machine with Mongo.
- Server (no DB): 936 pass / 111 fail. The only difference from the v87e baseline run in the same sandbox is the 6 new integration tests that need Mongo; no other test changed status. New passing tests: `analysisWindow.unit` (8: helper, measuredFrom / achievements / streaks / bodyPlanAdapt equivalence, source scan that fails when a `buildHistory` / `weightPoints` call skips the clamp) and `freshStart.unit` (2: exact write set with stubbed models).
- Web: 495 / 495 pass. Phone: 903 pass, 5 fail (gymMath, planEstimate, muscleStrip, foodCredit suites, none touched by this change); the same 5 were failing in the first run before the new test file was fixed.
- `checkWriteValidation`, `checkApiParity` and `checkSharedFiles` pass.
- Not verified on a device: the "calm not-enough-data" look of Home, Progress, Coach, Body plan, Journey and Wrapped (server answers are tested for no NaN only in the un-run integration test).
