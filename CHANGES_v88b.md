# v88b: baseline repair (tests only, no app behaviour changed)

Goal: a green, trustworthy test baseline before the next feature step. **No app code changed. No kcal number changed.**

## The one kcal model (checked, not changed)
`server/lib/energy.js`, `client/src/utils/energy.js` and `flexfit-mobile/src/utils/energy.ts` have the same code (compared after stripping types and comments: zero differences). `gymMath.js` / `gymMath.ts` and `gymExport.js` / `gymExport.ts` also match, and `gymMath.setKcal` agrees with `energy.sessionKcalParts` on every shared fixture case. The three `session-kcal-fixtures.json`, `plan-estimate-fixture.json` and `energy-fixtures.json` copies are byte-identical. So the phone had **not** drifted: its 5 failing tests were out of date. The code is right; the tests were fixed.

| Phone test | Was | Now | Why |
|---|---|---|---|
| gymMath "workouts CSV has one row per valid set" | est_kcal 7.4 | 4.3 | 10 reps at the 70 kg default: work 0.5 min at MET 6 = 3.06, rest 60 s at MET 2 = 1.23, total 4.29. 7.4 came from the model before rests were counted at MET 2. Plank (4.9) already matched. |
| foodCredit "76 min / 25 set" | 159 kcal | 81 | 0.7 x 115 (session is 115, the test already asserted that). 159 = 0.7 x 227, the old session number. Server test says 81. |
| foodCredit "steps counted in full" | burned 463 | 351 (= 115 + 236) | same old 227. Server test says 115 + 236. |
| planEstimate first render | `toBe(151)` | `toBe('151')` | `kcalText()` is typed `string` on purpose (it returns `'…'` while the weight is unknown). |
| muscleStrip source guard | looked for `aspectRatio` / `aspectRatio: PIC_RATIO` | checks `<BodyFigure width={figureWidth}` and that BodyFigure computes its height as `Math.round((w * FIGURE.height) / FIGURE.width)` | The strip now draws the BodyFigure SVG, not photo boxes. The intent of the guard (fixed ratio, no layout jump) still holds. |

New tests (web and phone, same fixture file): `kcalOneModel.test` (phone `.ts`, web `.js`): Gym-log set kcal equals the energy model on all 5 shared cases, the 4.3 CSV value, and 115 kcal -> 81 kcal food credit.

## Server
- `e2e_flows.test.js` "forgot: the answer does not wait for the mail": the test called forgot 4 times for `pw@example.com` (limit 3 an hour per email). It now signs up and uses its own `slowmail@example.com`. `authLimits.js` is unchanged.
- `test/helpers/mongo.js`: with `TEST_MONGO_URI` set, each test process now gets its own database `flexfit_test_<pid>` on that server (the URI's database name is ignored; `authSource` is pinned so logins keep working). Reason: every Mongo test file calls `dropDatabase()` and `node --test` runs files in parallel. New `test/mongoHelper.unit.test.js` (4 tests, no Mongo needed). What the 14 Mongo test files check is unchanged.
- `server/README.md`: new "Tests" section with the exact command.

## Known failing tests (not fixed, not in scope; found once the Mongo tests could run)
6 tests fail on a real Mongo, identically with files run alone, in order, or in parallel:
- `api.integration` "account deletion removes everything the person owns": the DELETE /api/account/me call answers 401 instead of 200.
- `sessionDelete.integration` (3): the session is created (201) but no `bp-` calorie entry exists. `bodyPlanRoutes.js` makes no entry without a body weight ("no silent 70 kg") and the test profile has no weight, so the test is probably stale.
- `freshStart.integration` (2, new in v88, never run before): "with old logs present" differs in `stepsTarget` (9000 vs 10000) between the two people; "screens answer calmly" gets `/api/coach/weight-jump -> insufficient`.
