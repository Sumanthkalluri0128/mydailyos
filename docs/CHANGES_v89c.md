# v89c: the dated Workout planner no longer makes duplicates

Server, web and phone. No calorie or minute number is computed or changed.

## Problem (verified in v89b)
- `POST /api/workout-plan` deduped by `clientId` only; neither client sends one, so adding the same workout twice made two rows.
- `POST /api/workout-plan/repeat` deduped only by `seriesId:date:slot`, and `seriesId` is `s-<Date.now()>` unless a `clientId` is sent. Neither client sends one,
  so repeating the same pattern twice (or two overlapping patterns) made doubles. `/copy-week` and `/transfer` already skipped day + kind + title.

## Rule (one place: `lib/workoutPlanner.js` `planKey`, `newOnly`)
- The same workout = same day + kind + title (title as cleaned on save). Minutes, exercises and note do not make it different.
- Already there: nothing is added, the existing one is returned unchanged (a done or skipped workout is never overwritten). No error.
- A `clientId` that was already used is checked first: the same request again returns its item (or, for a repeat, adds nothing), even if the person renamed or
  moved that item meanwhile. That is the offline replay behaviour, unchanged.

## Changes
Server
- `routes/workoutPlanRoutes.js`
  - `POST /`: replay by `clientId` first (`200`, `alreadyInPlan: false`), then the same-workout check (`200`, `alreadyInPlan: true`, `message: "Already in your plan"`), then the cap and create (`201`). A duplicate is answered before the 3000-item cap check, so a full plan says "Already in your plan", not "plan is full".
  - `POST /repeat`: only workouts that are really new are created; response adds `alreadyThere` (`created` is unchanged; `200` when nothing was new). A pattern that lists the same workout twice on one day makes one. Only what would be created counts towards the cap.
- `lib/workoutPlanner.js`: `planKey`, `newOnly` (pure).
Web and phone
- `packages/shared/src/workoutPlanView.js` (generated to the web and phone copies): `ALREADY_IN_PLAN`, `wasAlready`, `addedMessage`, `plannedMessage`.
- `WorkoutPlannerPage.jsx` and `app/workout-planner.tsx`: "Already in your plan" as an info notice (not success, not error) after Add to plan and Plan ahead; "Planned 4 workouts (5 already in your plan)" when some were new. The form closes as before.
Docs: `docs/WORKOUT_PLANNER.md` (rules).

## Tests
- `server/test/workoutPlanner.unit.test.js` (+4, no database): `planKey`, `newOnly`, replay, overlapping patterns on real dates.
- `server/test/workoutPlanDuplicates.unit.test.js` (7, no database): the real router over HTTP with the model stubbed in memory.
- `server/test/workoutPlanDuplicates.integration.test.js` (6, **needs MongoDB**): the same scenarios against a real database. Scenarios live in `server/test/helpers/workoutPlanDupScenarios.js`:
  add the same workout twice; repeat the same pattern twice; repeat overlapping patterns; offline replay (single and repeat, also after an edit or a move); done and skipped are never overwritten (add and repeat); a full plan still says "Already in your plan".
- `client/src/utils/workoutPlanView.test.js` (+2) and phone `src/utils/__tests__/workoutPlanMessages.test.ts` (2): identical cases.

## Not changed
- No unique database index: older plans may already hold doubles and an index build would fail on them. Two requests at the same instant, with no clientId, could still both add (the web and phone already ignore a second tap while one request runs).
- Title match is exact, as in copy-week and transfer ("Push" and "push" are different).
