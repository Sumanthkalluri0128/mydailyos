# v84: safer sign-in, one day budget, steps you can trust, steadier targets, web catches up

1. **Security.** A sign-in token issued before your last password change/reset is now rejected (`lib/sessionGuard.js`, checked in `requireAuth`, 30 s cache cleared on change/reset). The "forgot password" answer no longer waits for the mail, so an existing and an unknown email take the same time.
2. **One day budget.** `lib/dayBudget.js` is the single server helper (target + workout + steps - overlap + event room). Coach, weight estimate, over-engine, journey, assistant, meal plan and food credit all use it. The web Calorie balance now passes the event room, so it matches Home and the phone.
3. **Steps vs workout.** Step calories are reduced only for the minutes of a clock-based workout (a log with no sets); a logged-set workout is clock-free. Shared `overlapMinutesOf`, used by server, web and phone.
4. **No silent 70 kg.** `stepCalories` gives no number without a weight ("Calculating... add your weight"). The duplicate in `lib/steps.js` is gone; past days use the weight on or before that date. The server returns the converted kcal and `updatedAt`; web shows "steps updated HH:MM".
5. **Muscle legend.** The shared legend is "Main muscle / Secondary muscle" with the colours the pictures use; the muscleStrip test and a guard on the baked images were updated.
6. **Refresh on return.** Web refetches when the tab becomes visible or the network returns (at most every 20 s); the phone refetches on AppState "active" and re-syncs task reminders.
7. **Steps overwrite protection.** A manual entry is not replaced by a device value, and an older device reading does not replace a newer one (`measuredAt`, `lib/stepsMerge.js`). The server answers `{kept:'manual'|'older'}`.
8. **Web offline queue** now also holds edits and deletes (PATCH/PUT/DELETE) with local-id mapping, folds repeated edits, and lists changes that had to be dropped (Show / Dismiss). The 401/429/5xx retry rule is unchanged.
9. **Gym log sync is on by default** (web and phone), with a one-time notice, an off switch, and a note on what is not synced (Workout-tab plans and sessions).
10. **Target stability.** The daily gap fades out between 1.5 kg and 0.4 kg from the goal instead of switching off at a cliff; gaining is capped at 0.5% of body weight a week (new `gain-pace-high` note); heavy people on low calories get protein/fat/carb balanced toward carbs, with a `belowRda` flag when the budget cannot fit the 130 g carb minimum.
11. **Web features.** New "Food tools & fasting" page: saved meals, fasting timer, barcode lookup (camera scan where the browser supports it), upcoming tasks; plus a Personal records card on Exercise. Festival/trip events, diet break and the treat budget already existed on the web (Home and Weekly coach), so they were not rebuilt.
12. **Push notifications:** design only, see `docs/PUSH_NOTIFICATIONS_PLAN.md`. Nothing built.

- Tests: new `sessionGuard`, `dayBudget`, `stepOverlap`, `stepsMerge`, `targetStability`, `muscleStrip` (server); `returnRefetch`, `offlineApi`, `recordSync`, `stepOverlap`, `toolsHelpers` (web); `stepOverlap`, `refetchOnActive`, `targetStability` (phone, written but not run here).
- Version: all packages and `app.json` are now 84.0.0 (they said 82.0.0 while earlier notes were headed v83).

# Reload stays on the same page

- **Fix:** reloading (or a refresh after an update) used to throw you back to Home because the open page was only kept in memory. The page is now kept in the address (`#/food`, `#/weight`, `#/workouts` ...), so a reload, a copied link and the browser Back / Forward buttons all stay on the page you were on. Home has no hash. The old `#admin` link and the Google sign-in return still work.
- New: `client/src/utils/pageRoute.js`; wired in `App.jsx` (`setCurrentPage` + back/forward listener). Test: `src/utils/pageRoute.test.js` (also checks every page App.jsx shows is in the list).
- **Tabs inside pages stay too** (kept for this browser tab only, so a new visit starts fresh): Gym log (Log / Body / Progress / Export), Goals, Health, Progress period (Day / Week / Month / Year; "Custom" opens on the week), Workout planner (Week / Month), Body plan (Eating / Me / More), the workout History period and the Exercise muscles period. The Workout page's own views and the Training tab were already remembered. New: `utils/choiceStore.js`, `utils/persistedChoice.js`; test `src/utils/choiceStore.test.js`.

# v83 + History that shows what you did: server workouts, one muscle picture, progress

- **Why History said 0.** The Workout & Body > History tab listed only workouts saved in *this browser's* storage, while "My lifts" reads the server. A workout done on the phone, in another browser, or before the browser's storage was cleared left lifts on the server but nothing in History. History now merges this browser's workouts with the server's (same workout id is counted once, this browser's copy wins). Server-only rows carry a small "synced" tag and open like any other (sets, total lifted, delete).
- **Server:** new `GET /api/lifts/workouts?days=&date=` rebuilds each finished workout from the lifts, the Smart-program sessions and the calorie entries (`lib/workoutHistory.js`). Deleting a server-only workout uses the right call (Smart session, or the `wp-` / `ws-` calorie entry) plus its lifts; it stays hidden until the server has dropped it.
- **One muscle picture for the period.** New single front + back body (`bodyFigure.js`, shared with the phone) with all 24 muscle regions as separate shapes, so every muscle you trained in the week / month / all time is lit on ONE image: red = main muscle, orange = helper, deeper colour = more sets. Below it, the muscle groups by sets and days, and which groups were not trained.
- **Progress.** Workouts, sets and kg lifted against the previous week / month, and an 8-week chart (bar = kg lifted, number = workouts). The shared logic is `muscleProgress.js`.
- Group sets count the busiest part of the group (adding the parts would count one squat set four times).
- Tests: `src/utils/muscleProgress.test.js`, `server/test/workoutHistory.unit.test.js`; browser check `e2e/history.mjs` (`npm run e2e:history`).
- Note: the older `tools/syncShared.mjs` copy was brought level with `repo-root-tools/syncShared.mjs`; the sync tool now also drops `.js` from sibling imports in the phone copy.

# v82 + one weight: body weight is entered on the main Weight page only

- **One source for body weight.** The Gym log's Body tab no longer has a weight box. Body weight there (BMI, lean mass, the weight chart, goal progress, the calories of an exercise with no weight set) now comes from the weight you log on the main Weight page / Home (`utils/mainWeight.js`, fed by `App.jsx`). The Body tab shows it read-only with a "Log weight" link; days that only have a main-page weight appear in History as read-only rows.
- **Exercise page:** the "Weight" box is gone; the calorie estimate and the saved log use the main weight.
- **Workout plans:** the "Body weight" box on My plan is gone; the main weight is used for calories (the plan's own copy is only a last fallback when no weight is logged anywhere).
- **Old gym-log weights** typed before this change stay in your backup file but are ignored on screen. The gym log's own sync still stores only measurements; main weights are never copied into it.
- Left as is on purpose: Profile / Account / onboarding / North Star weight fields (these are the main place) and the Gym log goal's target weight.
- Test: `src/utils/mainWeight.test.js`.

# v82: one calorie number, plan times that match, muscle pictures everywhere

- **One workout calorie model on the server, the website and the phone.** `sessionKcal` (shared `energy`) adds up the lifting set by set (with its rest), plus warm-up and cool-down that were done, plus only a light MET 2 for the rest of the clock (walking between machines, setup). The old flat "MET 5 x wall-clock minutes" charged every rest minute at full effort: a 76 min, 25 set, 78.7 kg workout showed 414-416 kcal and is now **227**. Rest stays net of resting energy (MET 1). The phone's `finishSession`, the website's `finishActive`, the server's `buildLogs` and the Smart-session entry all use it; both apps send the number they showed, so the server entry, History and the summary agree. A parity test keeps the three copies identical.
- **No more silent 70 kg.** Without a real body weight the model gives no number: the phone uses the profile weight, else the last workout's weight, else waits ("Working out your calories..."). Planned kcal show "..." until the weight is known, on the phone and on the web.
- **Summary = saved = History (phone).** The finished workout is worked out once when the summary opens; Save stores that same object (only feel, note and pain are added), so 414 vs 416 and 75 vs 76 min can no longer happen, even if you wait a minute before tapping Save. Every kcal tile now says "kcal (est.)" with no "~".
- **A planned day has one estimate.** Minutes and kcal for warm-up + main sets + cool-down come from the same `plannedDayEstimate`, used by the web plan builder and the phone's Today, Plan and day overview. The phone's flat guess for custom plans (`sets x 2.5 + 10`, MET 4 for every day) is gone. Warm-up and cool-down lists from the server plan now reach the phone and count. Library-missing exercises are registered with their real unit (a plank is seconds, a walk is minutes), category and real muscle tags before anything is worked out, so the first render is right.
- **Food earned from exercise.** The credit is unchanged (0.7 x (burned - baseline)) but it now receives the new burn, and steps taken during a logged workout are no longer counted on top of it (`stepOverlapKcal`: at most workout minutes x MET 2, never more than the steps). Home, Food, the balance card, the widget and the server pass the day's workout minutes; `stepOverlap` is added to the activity and progress summaries. The 76 min / 25 set session earns about 159 kcal of food on a sedentary plan, not about 293.
- **Muscle pictures on every workout screen.** A compact strip (red = main muscle, orange = helper) on the phone's Today tab, day overview, live workout (current exercise), "Workout complete" summary and History cards, and on the website's Today card, History cards and summary. Plan screens show the planned exercises, summaries and History show only what was done. Exercises no rule knows fall back to their category, then to the Full body picture; rest days and stretch-only days say "No muscle work".
- Tests: shared fixtures for your workout and plan day (server, web, phone), calorie and plan parity tests, the summary-equals-saved test, a food-credit test with a source guard (every `dayBalance` with steps passes the workout minutes), and muscle picture tests. A few existing tests that pinned the old flat formula were updated on purpose (web `workoutStore`, phone `workoutEngine` x2 and `customPlan` x2, `smartPlan` now passes a weight, server `strength` Squat 24 -> 18 kcal).
- Housekeeping: version 82.0.0 everywhere (`version.json`, every `package.json`, the lockfiles' own version, `app.json`, and the shared package, which `syncVersion` now also keeps in step); folders renamed to `mydailyos-web-v82` and `MyDailyOSMobile-v82`.

# v80: web and phone in sync (lifts and your own plans)

- **Your own workout plans now reach the phone.** Plans made in "My plans" on the web, and which one is in use, were only in the browser. They are now kept on the server (`/api/custom-plans`, new `CustomPlanSet` model, in export, restore and account deletion). The phone downloads them, runs the one in use (same days, exercises and live workout as Smart and Classic), lists them under **My plans** in the Workout tab, and follows the web when you switch plan there. Switching on the phone is sent back, so the web follows too. Exercises the phone does not have are added from the plan. The phone cannot create or edit plans yet: edit them on the web.
- **One exercise, one id.** The web and phone named some lifts differently (`machine-chest-press` / `chest-press-machine`, `romanian-deadlift` / `rdl`, swapped alternatives...), which split a lift's history in two. The server now maps 148 web ids to the phone's (`server/lib/liftIds.js`) when saving and when reading, so old and new rows merge with no migration.
- **Phone: "My lifts"** in the History tab, reading the same `/api/lifts/summary` as the web (kg/lb, trend, chart, offline copy).
- **Deleting a workout deletes its tracked lifts**, on the phone (before: they stayed on the server and still showed on the web) and on the web (before: a failed delete was forgotten; now kept on a list until the server confirms).
- **Lifts are no longer lost on a failed upload.** Web: only a request the server will never accept (400/413/422) is given up on; 401/403/404 are retried, and waiting lifts retry every minute and when the connection returns. Phone: a temporary error leaves the workout unsynced so the whole send is tried again (it used to be swallowed).
- Web no longer sends exercises with no weight (bands, cardio, mobility) to the lift tracker, as the phone already did. The phone now sends the body weight the workout was finished with (it sent 0). Both "My lifts" views pass the device's own date, so a late-night workout is not left out by UTC.
- Tests: server `liftIds` and `customPlans`, web `customPlanSync` and `exerciseLoad`, phone `liftView`, `customPlan`, `customPlanStore`, `workoutDelete`, `workoutSyncFailure`. Fixed a stale `smartPlan` test.

# v79: muscle map uses the muscle picture library

- **Muscle map now shows real body pictures** (front + back, main muscle red, helper orange) instead of the drawn figure: 63 pictures (26 single muscles incl. Full body, 22 pairs, 15 triples) from the shared "Muscle Image Library" sheets (web `public/muscles/*.webp`, phone `assets/muscles/*.webp`, about 1.2 MB each). Biceps, Lats and Hamstrings are the corrected full-resolution renders. All pictures are the grey body; every picture sits in the same 1.3:1 box on black.
- **Which picture a day gets** (`imagesFor` in the shared `muscleMap.js`): the picture that lights up the most of the day's main muscles without lighting up much else, then one picture per leftover muscle, at most 4. Upper A = Upper body + Abs; Lower A = Abs + Quads + Calves, Glutes + Hamstrings; Fri = Legs + Abs. Cardio-only days use their helper muscles; rest days show a dash.
- **Week view** (`weekImages`): one picture per muscle trained, with "N days". The Week button is a 2 x 2 mosaic of the top four.
- The muscle list (chips with sets) under the pictures is unchanged and still names every muscle.
- The old drawn `FIGURE` body data is removed from `muscleMap.js`. Service worker now also caches `/muscles/`.
- Tests: 7 new in `muscleMap.test.js` (15 pass in that file). NOT run: the full suites and the apps (no node_modules here); the changed JSX/TSX files were syntax-checked only.


# v78: add-exercise list, weights that match the exercise, muscle map, My lifts

- **Add exercise** (Plans): the list is always open now. It starts on "For this day" (the muscles the day already trains), or everything when the day is empty; muscle chips and search change it. Not-yet-added exercises sort first.
- **Weights while training** (web + phone): each exercise asks for the right weight: *Each hand* (one dumbbell; both count in the volume), *Total* (bar + plates, machine stack, goblet squat), *Body weight* (+ optional extra for a vest/plate), *Assisted* (machine help; less is better). Chips switch it per exercise and the choice is remembered; switching each<->total converts the weight. Bands, cardio and mobility ask for none.
- **Stored in the database**: `POST /api/lifts` (new `LiftEntry` model, one row per workout + exercise, safe to repeat) for every finished workout of any plan; `GET /api/lifts/summary` and `GET /api/lifts?exercise=` read it; `DELETE /api/lifts/session/:id` follows a deleted workout. Smart sessions also keep `mode` / `totalKg` per set. `weightKg` still means exactly what was typed, so progression rules are unchanged. In export, restore and account deletion.
- **My lifts** (History tab): last weight, best, trend and a small chart per exercise.
- **Muscle map**: front/back body with each muscle highlighted (main = red, helper = amber), split into parts (upper / middle / lower chest, front / side / rear shoulder, three quads...). A strip of 7 small bodies for the week plus a Week total; tap a day for the big picture and the list of every muscle of each touched group. Web: My plan and inside the plan editor. Phone: Plan tab.
- Shared source: `exerciseLoad.js`, `muscleMap.js` (packages/shared; copies in web utils and phone utils).

## v75 - Weighing scales: a different scale no longer looks like weight gained or lost
- New "My scales" (Weight screen -> "Using a different scale? Add it"). Name your scales (Home, Gym, Office...), pick one when you log; the app remembers the last one you used on that device. Quick weigh-ins (command palette, phone check-in) use that scale too.
- A weigh-in is stored exactly as the scale showed it (`weightKg`) with its `scaleId`. Every analysis now reads CALIBRATED weights: reading - the scale's offset, in "main scale" terms. One module does it (`server/lib/weightScales.js` maths, `server/lib/weightData.js` database access); trend/coach/daily + weekly decision, calorie plan, measured maintenance, plateau, weight estimate, progress charts, day view, share page, wrapped, weekly email and profile numbers all go through it.
- Offsets are learned automatically from days you weighed on both scales (median of up to 10 same-day differences) or typed by hand ("Use learned" switches back). Weighing on two scales the same day keeps both entries (one entry per day PER scale); analysis uses that day's calibrated mean.
- "Make main" re-expresses every offset against another scale (nothing is rewritten). Deleting a scale keeps its weigh-ins: they move to the main scale at their calibrated value (a same-day main reading wins), so no trend changes. The main scale cannot be deleted.
- Existing entries (no scale) belong to the main scale, so nothing changes until a second scale is added. `Profile.currentWeightKg` is now the newest calibrated weight.
- API: `GET /api/weight` returns `weightKg` (calibrated), `rawKg`, `scaleId`, `scaleName`, plus `scales` and `referenceId`. `POST /api/weight` takes `scaleId` (unknown = main). New `PATCH /api/weight/:id` (fix scale/reading/note), `GET|POST /api/weight/scales`, `PATCH|DELETE /api/weight/scales/:id`, `POST /api/weight/scales/:id/reference`.
- CSV import compares with / writes to the main scale only; CSV export puts the scale name in `details` for weight rows.
- Tests: `test/weightScales.unit.test.js` (7, pass), a scales case in `test/api.integration.test.js` (needs Mongo). NOT run: the full server and client suites, the apps (no node_modules / no network here); changed JSX/TSX files were syntax-checked with esbuild only.


## v72 - Macros say what they are sized to, entries that disagree with themselves are flagged, autopilot is on by default
- Home "Macros Today" now shows one line saying which calories the macros are sized to ("today's N kcal budget" or "the plan's N kcal"). My Plan says its numbers are the base ones that Home resizes each day: earned activity adds carbs and fat, protein stays put. Same wording comes from the shared model (`resolveTargets().macroBasisNote`), so web and phone cannot drift.
- Food entries whose calories disagree with their own macros (protein 4, carbs 4, fat 9 kcal per g; gap 15%+ and 40 kcal+; needs two macros to judge) are flagged on the food screen and listed in the day summary (`summary.mismatches`). The day still counts the calories as logged; the flag only says which entry to fix. Shared rule: `macroMismatch` in energy.js.
- Autopilot: the coach's safe auto-adjust (calorie/pace change of at most 150 kcal above your floor, or a steps rise) is now ON unless you switch it off yourself. A profile that only carries the old stored "off" is treated as on; touching the switch saves `goals.coachAutoChosen` so your choice is kept. Every automatic change is still in the changelog with one-tap undo.
- Considered and NOT changed: a "very active" day level (1.725) for 15k+ step days. Your own log (5 weeks, measured maintenance about 2,600 kcal = 1.50-1.53 x resting) matches the existing 1.55 cap, so a higher level would have overstated maintenance. Steps and logged workouts stay additive (a treadmill session is not in the phone's step count).
- Tests: `test/energyTrust.unit.test.js` (4). Server suite 699 pass, 9 fail, the same 9 that failed before this change (missing modules / sticker / google mail); client suite 215 pass.
- energy.types.txt: autoActivity type now has `multiplier`, so regenerating the phone copy no longer drops it.

## v71 - Automatic activity follows your real week
- Automatic mode no longer drops your calories after two quiet days. Each of the last 7 days gets its own multiplier (no activity 1.2, light 1.375, moderate 1.55, from steps + training) and maintenance uses their average, so the target tracks what you actually do. Days with nothing synced are skipped, not counted as lazy; fewer than 3 usable days keeps the previous reading.
- Shared energy model: new autoMultiplierOf (server, web and phone copies stay identical). Manual mode is unchanged.
- Profile page: the "Worked out for you" number now uses the same live values as My Plan (activity mode, 7-day reading, measured maintenance, calorie floor), so the screens agree.
- Day guide notes and maintenance basis reworded to match. New tests in test/dailyCoach.unit.test.js.
- scripts/diagnoseCalories.js: read-only report that explains a user target.
- v71 sync audit: coach "no-activity day" note now compares against the live (7-day) maintenance; day guide shows "7-day average" as its basis; client/src/utils/calories.js uses the shared multiplier table; the daily refresh never recomputes for an earlier date (no web/phone flip-flop); shared fixtures (server, web, phone) and the web-vs-server parity test now cover the 7-day average.

## v73
- Plan builder: 7 ready-made plans + Blank + Classic copy; every day = warm-up + main + cool-down with live kcal/minutes (utils/planKit.js).
- Exercise logger redesigned on web and mobile: week strip, search-first picker with pictures, +/- steppers, live kcal, quick-add ("bench 3x10 60").

## v74
- Gym log / Exercise logger: a blank weight is now a body weight set. Shown as "@ BW", counted in volume at your body weight on that day, and recalculated for old entries too (see docs/GYM_LOG.md). Records for these sets stay rep-based. CSV gained `weight_type`.
- Medicines: reminders for one medicine with several times no longer ring twice (phone: the reminder scheduler could run twice at once and leave the first set ringing; it now runs one at a time and clears leftovers. Quiet hours that pushed two doses onto the same minute now give one reminder). Web reminder timers have the same overlap guard.
- Phone: the medicine notification has a "✓ Taken" button that ticks the dose(s) without opening the app and cancels its remaining reminder.

## v77 – plan editor: copy / move to many days, compact list, forgiving search
- **Copy or move to any days, one or many at once.** Editor ("My plan"): tick exercises (or tick none for the whole day), tap "Copy or move…", choose any days (or All days / Weekdays) and press Copy or Move. An exercise already on a day is never doubled; an empty day also gets the warm-up and cool-down. (`transferItems`, `transferDay` in utils/customPlans.js.)
- **Phone workout planner (dated):** "Copy / move" on a workout, "Copy / move day" or ticked workouts, to any days in the next 4 weeks (also "Same weekday ×4", "Next 7 days"). New route `POST /api/workout-plan/transfer`.
- **Less space.** The exercise list is folded until you type or tap a muscle group, shows 12 rows in a short scrolling box, rows are one line with a small picture; day exercises are one line each (tap for sets / reps); warm-up and cool-down fold once filled; the warm-up / cool-down rows no longer squash their names (CSS grid).
- **Search finds similar words.** New utils/exerciseSearch.js (identical on web and phone): typos ("sqaut"), plurals, "pushup" / "push up", word order, short forms (db, bb, abs) and everyday words (tummy, jog, quads). When nothing matches fully, the closest matches are shown.

## Treadmill / run speed unit (km/h, mph or min/km)
Treadmill, Running, Walking and every other minute-timed cardio set now has a "Speed in" picker: **km/h**, **mph** or **min/km**. Type what the machine shows; the app stores pace (min per km) as before, so old logs, the calorie maths (ACSM speed + incline) and exports are unchanged. Changing the unit converts the numbers already typed. The choice is saved per account (`profile.speedUnit`, default km/h) and also drives how sets are shown ("30 min @ 6 km/h"). Distance shows km and miles. Helpers in `gymMath`: `parseSpeed`, `fmtSpeed`, `convertSpeedText`, `speedUnitOf`, `speedLabel`, `speedHelp`.

## Today tab counts workouts done anywhere (web)
- Workout & Body > Today now reads this browser's workouts AND the ones the server has (phone, other browser). Before, a workout finished elsewhere left "This week 0/6", "Streak 0", "All time 0" and "Start workout".
- Code: client/src/pages/WorkoutPlanPage.jsx (everySession, withServerDone, TodayView).
