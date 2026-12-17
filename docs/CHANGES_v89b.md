# v89b: stop meal plans from doubling

Server, web and phone. No kcal number changed; no new numbers: kept meals use the kcal / protein already stored on their rows.

## Problem
- `POST /api/plan/rescue-day` (Fix my day, gentle day) deleted only its own earlier rows, then inserted a full day.
- `POST /api/plan/diet-day/apply` (Healthy day) deleted only its own earlier rows, then inserted a full day.
  Both left a day already filled by Plan my week (`/api/meal-plans/auto`) or by hand with a second set of meals.
- `POST /api/meal-plans/templates/:id/apply` with `replace:true` freed every slot that had a non-logged row, including a locked one, so the template added rows beside a locked meal.

## The rule (same as Plan my week)
- An eaten meal (a plan row marked logged, or paired with a log) keeps its slot.
- A meal with a locked row keeps its slot and all its rows.
- Every other pending (not logged, not locked) row of a meal that is about to be planned is removed first, whoever made it.

## Changes
Server
- `lib/dayClear.js` (new): `daySlots`, `protectedMeals`, `clearableIds`, `loadDaySlots`, `clearForPlan`, `placeDayRows`. One place for the rule above.
- `routes/planRoutes.js`: rescue-day treats locked meals like eaten ones (their stored kcal / protein come off the day's budget, the meal is not re-planned) and replaces pending rows of the meals it plans. Response keeps `fixedMeals` (eaten), adds `lockedMeals`, `lockedCalories`; `eatenCalories` is still what was logged. diet-day/apply skips eaten and locked meals (no foods are adopted for them) and replaces the rest; response adds `skippedMeals`.
- `lib/planTemplate.js` `slotsForApply`, used by `routes/planTemplateRoutes.js`: with `replace:true` a slot is freed only if nothing in it is eaten or locked. The query now also selects `locked`.
Web and phone
- Same server result on both. The Healthy day message adds "Kept your lunch as it is" when a meal was kept (`utils/plannedDay.js` / `.ts`, same test on both). Fix my day (both) adds "the lunch you kept" the same way.

## Tests
- `server/test/dayClear.unit.test.js` (16, no database): rule, Plan my week then Fix my day, Plan my week then Healthy day, hand-added then Fix my day, run twice, logged rows, locked rows, other dates, template twice, template replace:true with locked and eaten meals.
- `server/test/dayDoubling.integration.test.js` (5, needs MongoDB): the same scenarios through the real routes.
- `client/src/utils/plannedDay.test.js` and phone `src/utils/__tests__/plannedDay.test.ts`: identical cases.

## Not changed (waiting for a decision)
- Template apply still looks only at plan rows, not at food eaten without a plan row (see the report).
