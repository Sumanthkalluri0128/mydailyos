# Manual test checklist v91: weight, measurements, target weight, meal plans, workout plans

Web and phone. This is a **second** list next to `MANUAL_TEST_CHECKLIST.md` (cold start, workout delete/edit, reminders); it does not repeat that one.
The automated tests cannot cover a real phone, a real server or a real database, so this list does.

How to use it: do each step on **web** and on the **phone** (the two columns are "W" and "P"; tick both). "Expect" is what must happen. When something differs, write down the step number, what you saw, which device, and the time.

A note on numbers: the apps never invent calories or minutes. Every kcal or minutes figure on screen comes from the shared functions (`sessionKcal`, `planKit.dayEstimate`). So the check is never "is this number right?" but **"do web, phone and Home show the same number for the same thing?"**

## 0. Before you start

- [ ] Server deployed and awake: `https://<your-server>/api/health` answers (a free host can take a minute).
- [ ] Phone: a release or preview build (not Expo Go). Web: open in a browser. Both signed in to the **same test account**.
- [ ] The test account has: a profile with height, sex and age; a few weigh-ins over 2+ weeks; some foods logged today; at least one workout in the planner.
- [ ] You know how to turn **airplane mode** on and off on the phone.
- [ ] Write down the build number, the server date and today's date next to your results.

## 1. Body weight (one weight everywhere)

All weight comes from the main **Weight** page. Home shows it too; the Gym log does not take weight.

- [ ] 1.1 W+P: Weight page, type `81.4`, Save. Expect: one new row for today; Home shows the same weight after a refresh.
- [ ] 1.2 W+P: use the **Down 0.1 kg / Up 0.1 kg** buttons. Expect: the field moves by 0.1 and nothing is saved until you press Save.
- [ ] 1.3 W+P: type `19.9` and then `400.1`. Expect: a message "Enter a weight between 20 and 400 kg.", nothing saved. Type `20` and `400`: accepted (delete them again after).
- [ ] 1.4 W+P: type letters, an empty box, `-5`. Expect: refused with a message, never saved, no crash.
- [ ] 1.5 W+P: save a weight, then save a different weight on the **same day**. Expect: no crash and no doubled weigh-in that day; note which one the app shows as the day's weight and that web and phone agree.
- [ ] 1.6 W+P: add a note ("morning, after gym"), Save. Expect: the note shows on the row on both devices.
- [ ] 1.7 If you have more than one scale: pick **Which scale**, save. Expect: the row names the scale; a row from another scale says "counts as ..." where the number is adjusted, and web and phone show the same adjusted number.
- [ ] 1.8 W+P: **Delete** a weigh-in (use a test one). Expect: gone; reload / refresh the other device: gone there too.
- [ ] 1.9 Phone, **airplane mode**: save a weight. Expect: it shows at once. Go online. Expect: within a minute it is on web, exactly once.
- [ ] 1.10 Web, then phone, in turn: save a weight on web, then pull to refresh on the phone, and the other way round. Expect: both always agree.
- [ ] 1.11 Units: switch the weight unit (kg / lb) in settings on one device, save a weight, switch back. Expect: the stored value does not drift (81.4 kg stays 81.4 kg after the round trip), on both devices.
- [ ] 1.12 Home: the weight is blurred until you tap it. Expect: tapping shows it. Write down whether it blurs again after you leave and return; web and phone should behave the same.
- [ ] 1.13 Gym log > Body: there is **no** body weight field. Expect: it shows the weight from the Weight page.
- [ ] 1.14 History / trend on both: the line moves with the entries you added and deleted; web and phone show the same trend figure.

## 2. Measurements (tape and body fat: one store)

Tape types: neck, shoulders, chest, waist, hips, forearm, arm L / R, thigh L / R, calf, plus body fat. Ranges in cm: neck 20-70, shoulders 60-200, chest 50-200, waist 40-200, hips 50-200, forearm 10-60, arm 10-80, thigh 20-120, calf 15-70. Body fat 2-70 %.

- [ ] 2.1 W+P: Health > Waist: type `88.5`, Save. Expect: one row for today. Gym log > Body shows 88.5, and the Body plan no longer asks for waist.
- [ ] 2.2 W+P: Gym log > Body: type waist `88.0`, Save. Expect: Health > Waist shows ONE row for today with 88.0 (the second save **updated** the first).
- [ ] 2.3 W+P: go through every type once with an in-range value. Expect: each saves, each shows on Health and in the Gym log Body tab.
- [ ] 2.4 W+P: just under and just over each limit for **three** types (for example waist 39.9 / 200.1, neck 19.9 / 70.1, bodyFat 1.9 / 70.1). Expect: a message, nothing saved. Exactly on the limit: saved.
- [ ] 2.5 W+P: left and right arm and thigh with different values. Expect: both sides kept separately, both visible, neither overwrites the other.
- [ ] 2.6 W+P: neck + waist (+ hips for women) entered. Expect: Body plan body fat says it comes from the **tape**, and equals the Gym log "Where you are now" figure.
- [ ] 2.7 W+P: log body fat `18`. Expect: Body plan and Gym log both say 18 % (logged), not the tape estimate.
- [ ] 2.8 W+P: later measure a **newer** waist or neck than that body-fat entry. Expect: the estimate follows the newer tape reading, as long as it is newer than the logged 18 %.
- [ ] 2.9 Phone, **airplane mode**: save a waist. Expect: it shows at once with a "will sync" mark. Go online. Expect: it appears once on Health on both devices, no duplicate.
- [ ] 2.10 Offline late arrival: on the phone offline, save waist 87.0 for today. On web, online, save waist 88.0 for today afterwards. Bring the phone online. Expect: the **newer** entry (88.0, saved later) wins; the older one does not overwrite it.
- [ ] 2.11 Gym log > Body: type only a **note** for a day and Save. Expect: the day is kept with its note; no tape value invented.
- [ ] 2.12 Delete a measurement on the Health page. Expect: gone on both devices. Deleting a Gym log day removes only its note.
- [ ] 2.13 Old Gym log data (a device that still has old local tape values): open the app online. Expect: the values appear on Health once; a second app start changes nothing; the same record on two devices adds nothing twice.
- [ ] 2.14 Trends: Health shows trends for the tape types you filled. Expect: web and phone show the same change figures.
- [ ] 2.15 Sex not set in the profile: body-fat estimate counts as male. Expect: no crash; web and phone give the same figure.

## 3. Target weight and goal

The goal weight is saved once in the profile. It can be changed in North Star ("Goal weight (kg)"), in the Gym log Body tab ("Target weight", optional "Target date") and in onboarding. The Body plan shows it as "Target weight".

- [ ] 3.1 W+P: North Star: set goal weight `74`, Save. Expect: Body plan shows "Target weight 74 kg" (when the mode is losing weight); Gym log Body shows 74 (in your unit).
- [ ] 3.2 W+P: change it in the **Gym log** to `75` with a target date. Expect: North Star and Body plan show 75 after a refresh, on web and on phone.
- [ ] 3.3 W+P: open the Gym log Body tab and Save **without** touching the target field. Expect: the goal weight is unchanged (a unit round trip must not rewrite it).
- [ ] 3.4 W+P: switch unit kg/lb, open the Gym log, Save without editing the target. Expect: still 75 kg.
- [ ] 3.5 W+P: clear the goal weight field and Save. Expect: the goal is removed everywhere, Body plan stops showing a target; no crash.
- [ ] 3.6 W+P: invalid values (`0`, `-3`, letters, `1000`). Expect: refused or not saved, never stored as a nonsense goal. Write down the exact message you saw.
- [ ] 3.7 Goal **above** your current weight (for example 90 when you weigh 82). Expect: no crash and no negative pace. Write down which mode the Body plan shows (gain, hold or lose) and that web and phone show the same.
- [ ] 3.8 W+P: goal very close to current weight (within 0.5 kg). Expect: "Hold steady" or a sensible short plan, no error.
- [ ] 3.9 Goal that needs a big weekly loss. Expect: the weekly pace shown never goes above 1 % of body weight a week; write down whether the screen says it was capped, and that web and phone show the same pace.
- [ ] 3.10 After changing the goal: the calorie and protein target on Home. Expect: web, phone and Home show the **same** target for the same day; the Body plan numbers match the target shown on Home.
- [ ] 3.11 Phone, **airplane mode**: change the goal weight. Expect: shown at once, saved when online; check web afterwards.
- [ ] 3.12 Target date in the past or very near. Expect: a sensible message or a longer plan, never a crash.

## 4. Meal plans

Screens: Planner (web `PlannerPage`, phone Plan). Actions: Plan my week, Fix my day, Healthy day, Lock / unlock, Swap, Clear day / Clear week, Copy week, Grocery list, template apply.

- [ ] 4.1 W+P: **Plan my week** on an empty week. Expect: every day has meals; day totals shown. Open the same week on the other device: identical meals and totals.
- [ ] 4.2 W+P: press **Plan my week** again on the same week. Expect: no doubled meals (same meals per slot, or replaced, never both).
- [ ] 4.3 W+P: on a day filled by Plan my week, run **Fix my day**. Expect: meals do **not** double; if a meal was eaten or locked, the message says you kept that lunch (or other meal) as it is.
- [ ] 4.4 W+P: on a day filled by Plan my week, run **Healthy day** and apply it. Expect: no doubling; eaten and locked meals kept; the message says "Kept your lunch as it is" when one was kept.
- [ ] 4.5 W+P: run Fix my day or Healthy day twice in a row. Expect: the second run does not add more rows.
- [ ] 4.6 W+P: hand-add a meal to a day, then run Fix my day. Expect: your hand-added pending meal is replaced, not left beside a new full day.
- [ ] 4.7 W+P: **Lock** one meal, then Plan my week / Fix my day / apply a template with replace. Expect: the locked meal and all its rows stay; nothing is added beside it.
- [ ] 4.8 W+P: mark a planned meal as eaten (**Log what I planned** or log it). Expect: it keeps its slot through re-planning; it is not logged twice in the day total.
- [ ] 4.9 W+P: **Swap** a meal. Expect: it changes, the meal total and day bar follow; the other device shows the same after refresh.
- [ ] 4.10 W+P: change an item's amount (amount editor / 25 % buttons), then **move** it to another meal and another day. Expect: totals follow on both devices.
- [ ] 4.11 W+P: **Clear day**, then **Clear week**. Expect: pending items are cleared; note what happens to eaten and locked items (they should be kept, as with re-planning) and that web and phone agree; no crash. (Use test weeks.)
- [ ] 4.12 W+P: **Copy week** to the next week. Expect: meals copied once; copying again adds no doubles.
- [ ] 4.13 W+P: apply a saved week **template** twice. Expect: no doubling. Apply it with replace on a day that has an eaten or locked meal: that meal is kept.
- [ ] 4.14 W+P: **Grocery list**. Expect: it lists the planned items; copy works (a "Grocery list copied" message); items already marked "have" are left out.
- [ ] 4.15 Allergens / food preferences set in the profile. Expect: an excluded food never appears in a planned day, a swap, or Fix my day.
- [ ] 4.16 Phone, **airplane mode**: remove, change amount, move and add planned items, then go online. Expect: matches the server and web, no duplicates, and a clear "needs a connection" message for Auto-plan and Swap. (More offline planner steps: section 8 of `MANUAL_TEST_CHECKLIST.md`.)
- [ ] 4.17 Day totals: for one planned day, the kcal and protein shown on the planner, on Home ("planned") and on the other device are **the same numbers**.

## 5. Workout plans (the dated Workout planner)

Screens: web `WorkoutPlannerPage`, phone Workout planner. Actions: Add to plan, Plan ahead (repeat), Copy week, Move, Skip / Undo, Start, Done.

- [ ] 5.1 W+P: **Add to plan**: a workout for tomorrow. Expect: it appears once on both devices.
- [ ] 5.2 W+P: add the **same** workout again (same day, same kind, same title). Expect: an info notice **"Already in your plan"**, no second row, not an error.
- [ ] 5.3 W+P: change only the minutes or the note and add again. Expect: still "Already in your plan" (minutes and note do not make it different).
- [ ] 5.4 W+P: change the **title** ("Push" to "Push day"). Expect: this counts as a different workout and is added. (Known: "Push" and "push" also count as different.)
- [ ] 5.5 W+P: **Plan ahead** a pattern (for example Mon / Wed / Fri for 4 weeks). Expect: "Planned N workouts"; the planner shows them on both devices.
- [ ] 5.6 W+P: do the **same** Plan ahead again. Expect: "Already in your plan", nothing doubled. Then an **overlapping** pattern (for example Mon-Fri). Expect: only the new days are added, with a message like "Planned 4 workouts (5 already in your plan)".
- [ ] 5.7 W+P: a Done or Skipped workout, then add / Plan ahead the same one again. Expect: the done / skipped one is **not overwritten** or reset.
- [ ] 5.8 W+P: **Copy week** into next week, twice. Expect: copied once, no doubles.
- [ ] 5.9 W+P: **Move** a workout to another day. Expect: it leaves the old day, appears on the new one, once, on both devices. Move it onto a day that already has the same workout: it is not doubled.
- [ ] 5.10 W+P: **Skip** a workout, then **Undo**. Expect: back to planned. Skip and do not undo: it stays skipped after a refresh.
- [ ] 5.11 W+P: **Start** from the planner. Expect: the walk-through opens with planned sets, reps and weight pre-filled; finishing marks it **Done**, and the day's Done line shows the day's total.
- [ ] 5.12 W+P: two workouts on one day. Do one. Expect: the day is not "done"; the other is still planned; the reminder / list names only the other.
- [ ] 5.13 Minutes and kcal: for one planned workout, the minutes and kcal shown on web, phone and Home are **the same numbers**. Then log it for real: the logged kcal still comes from the shared model; compare web and phone again.
- [ ] 5.14 Phone, **airplane mode**: add the same workout twice and Plan ahead twice. Go online. Expect: one workout, one set of repeats, no doubles (the server replays by id and skips what is already there).
- [ ] 5.15 Phone offline then web: add on phone offline, add the same workout on web online, bring the phone online. Expect: one row.
- [ ] 5.16 A very full plan (if you have one close to the limit). Expect: adding a duplicate still says "Already in your plan", not "plan is full".
- [ ] 5.17 W+P: delete a planned workout. Expect: gone on both devices after refresh.

## 6. Across all five areas

- [ ] 6.1 Change weight, a measurement, the goal, one meal and one workout on the phone; refresh web. Expect: all five changes appear on web, once each.
- [ ] 6.2 Do the same from web; refresh phone. Expect: the same.
- [ ] 6.3 Kill and reopen both apps. Expect: nothing lost, nothing doubled.
- [ ] 6.4 Old app against the new server: with the previous phone build (or an old web tab), save a weight, a measurement, a meal-plan change and a workout-plan add. Expect: it all still works.

## 7. This release only (housekeeping)

This release moved files and set one version; it changed no behaviour. So:

- [ ] 7.1 W+P: sign in, open Home, open each of Weight, Health, Body plan, Planner, Workout planner. Expect: all load as before, no new error.
- [ ] 7.2 Server: `/api/health` answers; the server starts without any file from the old `server/*.whl` set.

## 8. After the check

- [ ] Anything that failed: step number, device, what you saw, a screenshot, the time.
