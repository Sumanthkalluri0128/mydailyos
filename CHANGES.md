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
