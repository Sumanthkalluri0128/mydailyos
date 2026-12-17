# Gym log (private, offline)

Log exercises (sets x reps x weight), body weight and tape measurements, set a body goal, see progress, and download everything.

**Body measurements are not kept here any more.** Tape measurements and body fat live in ONE store, the server's HealthLog, shared with the Health page and the Body plan (see `BODY_STORE.md`); body weight comes from the main Weight page. What follows about data staying on the device applies to everything else in the Gym log (exercises, goal, note, profile).

**Privacy:** by default all data stays on the device, in a copy that belongs to the signed-in account (phone: AsyncStorage key `flexfit_gymlog_v2:<email>`; web: localStorage, same key; the old shared `flexfit_gymlog_v1` is adopted once by the first account that opens the log and then removed). The log files themselves make no API call. Two things can leave the device, each from its own runner: (1) `gymSyncRunner`: each exercise's minutes and estimated calories, so Exercise and Home count them (always on); (2) `gymRecordRunner`: the log itself (exercises, body measurements, goal, profile) to the person's own account, **only after the person turns on Gym log > Export > "Sync across my devices"** (off by default, per account, per device). With it on the log is in the account export and is deleted with the account. Otherwise data leaves only via the Export buttons.


## Where
- Phone: Workout tab -> "Gym log & body tracker" card -> `src/app/gym-log.tsx`
- Web: menu -> Move & body -> Gym log (also Workout page -> More) -> `client/src/pages/GymLogPage.jsx`

## Code map
| File | Job |
|---|---|
| `utils/gymMath` | pure maths: e1RM, volume, PRs, trend, goal progress + ETA, BMI, Navy body fat |
| `utils/gymClean` | validation of stored/imported data |
| `utils/gymCatalog` | ~200-exercise catalogue merged into the picker |
| `utils/gymExport` | CSV (workouts: one row per set; body) and JSON backup builders |
| `utils/gymStore` | local storage + hook (phone: AsyncStorage, web: localStorage) |
| `utils/gymShare` (phone) / `gymDownload` (web) | share sheet / browser download |

The web `gymMath/gymClean/gymExport.js` are GENERATED from the phone's typed `.ts` files: edit the `.ts`, then run `node tools/genGymFromMobile.cjs` in the web repo (expects the two repos side by side).

Units: stored as kg / cm. Weight can be shown in kg or lb; tape measurements are cm.
Tests: phone `npx jest src/utils/__tests__/gymMath.test.ts`; web `npm test`.

## Calories burned (estimate)
`gymMath.entryKcal`: MET x 3.5 x body kg / 200 per minute (same formula as the Workout tab). Time per set = reps x 3 s + 60 s rest; holds use their seconds; cardio uses its minutes. MET comes from `metFor` (compound lifts 5, isolation/core 3.5, holds 3, cardio 2.3-9 by type). Body weight = your latest logged weight on or before that day, else 70 kg (the screen says when it is assuming 70). Shown in the editor, per exercise, per day, per week, and as `est_kcal` per set in the workouts CSV. It is an estimate only.

## Exercise catalogue
`gymCatalog` has ~200 common gym lifts (barbell/dumbbell/cable/machine/bodyweight/cardio/full-body). It is merged into the picker after the app's own library, by name, so nothing appears twice. It does not feed the workout plans or exercise photos. Add lines to `RAW` in `gymCatalog.ts` (phone) and regenerate the web copy.

## Treadmill / run pace
For minute-timed cardio (Treadmill, Running, Walking...) each set also takes an optional **average pace per km** (`GymSet.pace`, typed as `6:30` or `6.5`, accepted 2:00-30:00). With a pace, time x pace gives the distance, and calories come from the speed (ACSM equations, level ground: VO2 = 0.1 x speed m/min + 3.5 walking, 0.2 x speed + 3.5 running, MET = VO2 / 3.5; 6-8 km/h is blended so there is no jump). Without a pace the old per-exercise MET is used. Distance shows in the day list and as `pace_min_per_km` / `distance_km` in the workouts CSV. The synced Exercise row keeps the pace and km in its note. Helpers: `parsePace`, `fmtPace`, `speedKph`, `metForPace`, `setKm`, `entryKm` in `gymMath`.

## One logger for Exercise and Gym log (web + phone)
The Exercise page no longer has its own minutes-only form as the main way to log. It shows the same logger as the Gym log (`LogTab`, exported from `GymLogPage.jsx` / `gym-log.tsx`): the form follows the exercise you pick (lifts: sets x reps x weight, holds: seconds, cardio: minutes + pace). The old minutes form is folded under "Log by time only" for yoga, sports and anything without sets.
Server rows with `source: "gymlog"` are the mirror of a Gym log entry, so the Exercise page's "Today's activities" list hides them (the logger already shows them with edit / delete). Totals still count each entry once.
The Gym log's fallback body weight (used when you have not logged a weight in Body) now follows your profile weight (`setDefaultBodyKg` in `gymMath`) instead of a fixed 70 kg, so calories match the Exercise form.

## Body weight sets (v74)
Leave the weight blank on a rep-counted exercise and the set is a **body weight** set (push-ups, pull-ups, bodyweight squats, dips). It is still stored as `kg: 0`, so every entry you logged before this change is covered with no migration. Nothing stores the body weight itself: it is looked up when the number is shown (`bodyKgFn(body)` = your latest logged weight on or before that day, else your profile weight), so volume, "lifted", weekly volume and exercise progress recalculate whenever you log or correct a weight.
- Shown as `3 × 12 @ BW`; the weight box says "empty = body weight" and shows `BW` as its placeholder.
- Volume = typed weight, or body weight for a blank set, x reps. Timed sets (holds, cardio) have no volume. A typed weight is treated as the load itself (a +10 kg weighted pull-up logs 10; it does not add body weight on top).
- Records for body weight sets stay rep-based (a heavier you is not a "record"); e1RM is still only for weighted sets.
- Calories already used your body weight per minute, so they are unchanged.
- Workouts CSV: new last column `weight_type` (`weight` / `bodyweight`), and `set_volume_kg` is filled for body weight sets. `weight_kg` stays blank for them.
- Helpers in `gymMath`: `isBodyweightSet`, `setLoadKg`, `bodyKgFn`, `entryVolume(e, bodyKg)`; `dayStats`, `rangeStats`, `weeklyDays`, `exerciseSeries` take an optional `bwOf`. Without it they behave as before.


## Sync across devices (opt-in)

See `GYM_SYNC.md`.