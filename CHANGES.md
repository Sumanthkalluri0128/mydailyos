# v91.0.0 — one Goals screen, behind the flag "goals-hub" (web + server)
Off until you turn it on: web Admin > Flags, key `goals-hub`, enabled, then a list of emails or a percentage. It needs "simple-nav" (on by default) for the menu changes.
- **Goals** has Main goal, Daily targets, My goals and Rewards (collapsed). Same fields as before; no migration.
- **Profile, Body plan and My plan** link to Goals instead of editing goals. Training setup is under Workout.
- **Food** holds Meal planner, Recipes and My foods (they leave More).
- **New route** `POST /api/body-plan/training` saves the training setup only. **Deploy the server before the apps.**
- Gym-log body targets are shown read-only and are never written by Goals.

# v91.0.0 — six old database tests repaired (tests only, no app code changed)
All six failures listed in `docs/CHANGES_v88b.md` were test problems.
- **Account deletion:** the 401 was Bob's request, not the delete. An earlier test resets Bob's password, which ends his old sign-in; the test now signs him in again. The "nothing of hers is left" loop never had Alice's id, so it could not fail; it has it now.
- **Fresh start (2):** the comparison person did not have the same kept settings (steps target, calorie floor). The request helper let a body field called `status` replace the HTTP status.
- **Session delete (3):** the test person had no body weight, so no calorie entry is made (on purpose). One threshold (over 100 kcal) assumed clock minutes count; it now checks the shared model's exact number. New test for the no-weight case.
- **Open question, not changed:** a deleted account's old sign-in can still write data.

# v91.0.0 — housekeeping (web + server + phone, no behaviour change)
No app code, no calorie number and no minute number changed. Server, web and phone each got the same housekeeping.
- **Python wheels out of the server.** `pymongo-4.20.3-...whl`, `pymongo_inmemory-0.5.0-...whl` and `dnspython-2.9.2-...whl` were in `server/`. Nothing referenced them (checked code, config, CI, `render.yaml`, docs). They are not part of the project now; the zip carries them in a folder beside the project, `removed-from-server/`, so nothing is lost. Delete that folder when you are sure.
- **Notes moved into `docs/`.** `MUSCLE_VISUAL_FIX_V4..V9` and every `CHANGES_*` file (web: `CHANGES_v87e`, `v88`, `v88b`, `v89b`, `v89c`, `body_store`; phone: `v87e`, `v88b`, `v89b`, `v89c`) are in `docs/` now. `CHANGES.md` stays at the top. The one link that pointed at a moved file (`server/README.md` to `CHANGES_v88b.md`) was fixed. Not moved because they were not on the list: `COACH_V2.md`, `RELOAD_KEEPS_PLACE.md`, `README.md`, `REPO_ROOT_README.md` (web) and `AGENTS.md`, `DEPLOY_ORDER.md`, `RELOAD_KEEPS_PLACE.md`, `README.md`, `WIDGETS.md` (phone).
- **Left alone on purpose:** `repo-root-packages/shared` and the generated copies in `client/src/utils` (and the phone's `src/utils`, server `lib/`). `node tools/syncShared.mjs --check` still passes.
- **One version: 91.0.0.** `repo-root-version.json` (`version.json` at the repo root) says 91.0.0 and `node tools/syncVersion.mjs` wrote it into the web, client, server and shared `package.json` and the phone's `package.json` and `app.json` (they said 87.0.0). The Sentry release name is now `mydailyos@91.0.0`. The zips and their outer folders are named `mydailyos-web-v91` and `flexfit-mobile-v91`. The inner folders stay `mydailyos-web/` and `flexfit-mobile/`, because CI, the tools and two tests look for those names.
- **History:** `CHANGES.md` stops at v87d. v87e to v89c and the body store are in `docs/CHANGES_*.md`: `CHANGES_v87e` (loading speed, phone/web sync), `CHANGES_v88` (fresh start; web only), `CHANGES_v88b` (test baseline), `CHANGES_v89b` (meal plans no longer double), `CHANGES_v89c` (workout planner no longer doubles), `CHANGES_body_store` (web only; one store for body measurements). There is no v90 or v91 entry other than this one.
- **Manual test checklist:** `docs/MANUAL_TEST_CHECKLIST_v91.md` (same file in the phone's `docs/`): weight, measurements, target weight, meal plans, workout plans, on web and phone.
- **Tests added:** `server/test/housekeeping.unit.test.js` (7, no database) and the phone's `src/utils/__tests__/housekeeping.test.ts` (4): no `.whl` in `server/`, the notes are in `docs/` and nothing is left at the top, no dead link or name for a moved file, shared source and generated copies still exist, one version in every manifest, newest CHANGES entry names it.

# v87d — docs and test plan (no code change)
- **`render.yaml` documents four optional variables** (`SENTRY_DSN`, `KEEP_AWAKE`, `SEED_FOODS`, `SEED_ACTIVITIES`) as comments only, with their defaults. Nothing is added to `envVars`, so a Blueprint sync does not prompt for or change anything. `BOOT_FORCE` is mentioned there too.
- **`docs/MANUAL_TEST_CHECKLIST.md` item 1.5:** open the app with the server asleep; the saved data shows instantly (phone and web), then refreshes by itself. The automated tests cannot cover this (no real cold start).

# v87.0.0 — housekeeping (web + server)
- **One version.** `version.json` is 87.0.0 and `node tools/syncVersion.mjs` wrote it into every package.json and the phone's app.json (they said 84.0.0). Folders are named without a version: `mydailyos-web/`, `flexfit-mobile/`.
- **CI and tools use the real folder names** (`mydailyos-web/...`, `flexfit-mobile/`); `client/.stylelintrc.json` and the phone's `tools/auditA11y.mjs` exist, so those steps stay. Two tests that look for the phone folder (`energy_parity`, `portionGuides`) pointed at old names and silently skipped; now they run.
- **Pace reads `6:30/km`** (no space); `9.2 km/h` and `5.7 mph` keep it. One helper, `speedWithUnit()`, in gymMath, also used by the web history row.
- **workoutplan.css: 0 `!important`.** The rules that needed it now out-rank their competitors by selector (same computed styles in a before/after browser comparison).
- **POST /api/activities/gym-sync is validated** (`body(s.object(...))`: lists, at most 100 entries / 300 ids), like `/import`. Bad shapes are a 400 instead of being dropped silently.
- **`/api/health` apiLevel 61** also lists `day-include`, `lift-periods`, `overlap-minutes`, `ledger-v1`. Deploy the server before the new phone build.
- **`API_API_URL` is now `SERVER_URL`**; `client/README.md` ("API address") explains how classic and cookie mode use the address.

# v87c — server: quiet wake-ups, faster /api/progress/day (server only)
- **Boot work is marker-gated** (`server/lib/bootSeed.js`). One tiny read of `boot_markers/{foods,activities,indexes}`; the 762-food seed, the 96-exercise seed and `createIndexes()` on 37 models run only when the catalogue / exercise list / index definitions changed since the last *successful* run (marker written after success; a failed run repeats next boot). Unique idempotency indexes are part of the index fingerprint; nothing is ever dropped. `SEED_FOODS=false` / `SEED_ACTIVITIES=false` still switch seeding off. `BOOT_FORCE=true` re-runs everything once. `mongoose.set('autoIndex', false)` stops Mongoose repeating the index build on connect.
- **dayHandler** (`GET /api/progress/day`, `/history/day`, `/day/:date`): stage 1 = materialize recurring tasks (only for today ±1 .. +400 days, `needsMaterializing`) in parallel with the single profile load; stage 2 = day details, habits, weights, steps and the event extra in parallel (was 3 sequential stages). The loaded profile is reused (`getDayDetails(uid, date, { profile })`), so the profile is read once, not 2-3 times.
- **Short cache**: `cacheGet({ ttl: 60 s })` on the three day routes; any successful write by that person bumps their version (existing `bumpOnWrite`), so a write is never hidden.
- **`.lean()` added** (read-only results): `coachRoutes.js` Quick-add food lookup; `foodLogRoutes.js` Quick-add lookup (2 places: estimate, chai counter); `importRoutes.js` "Imported entry" lookup; `activityRoutes.js` activity lookup for logging; `weightRoutes.js` clientId replay lookup. All only read `_id` / plain fields. Left alone on purpose: anything that is changed and `.save()`d, or uses virtuals/`toObject` (User, Fast, TrainingProgram, FoodPreference, WorkoutPlanItem moves, scale moves, importer weight updates).
- **Lazy requires**: `weeklyDigest` and `mailer` in `progressRoutes.js`, `mailer` in `authRoutes.js`, `pdfReport` in `accountRoutes.js` (the weekly-digest and backup ticks in `server.js` already required theirs on first use).
- Tests: `server/test/bootSeed.unit.test.js` (11, pure; no database needed).

# v87b — sleeping server (web, same rules as the phone)
- Reads with a saved copy: ~6 s then the saved copy. Without: 45 s, retried inside a 70 s cap. Writes: one attempt, queued when it fails.
- ONE /api/health check shared with the banner; any real answer hides it.

# v87 — one-call start-up
- Dashboard start: 1 request (/api/progress/day?...&include=profile,habits,weights,tasks,steps) instead of 8.
- Server: include=profile now equals GET /api/profile; day summary gained sodium + stepDistanceKm; new include=tasks, include=steps; weights up to 1500.

# v86: workout progress verdicts (progressing / same / down), plateau nudge, estimated-max chart

- **Every lift now says whether you are progressing.** Best estimated max of the last 4 weeks vs the 4 weeks before: more than 2.5% higher = Progressing, within 2.5% = Same, lower = Down. Extra reps count (60 kg x 8 -> x 10 is +5%), and an assisted machine with less help counts as better. Under 2 days in either window it says "Need N more days" or "Building history" instead of guessing. (`server/lib/liftSummary.js`: `progress` on each lift, `overview` on the response of `GET /api/lifts/summary`.)
- **Headline at the top of History:** "Your strength ▲ +4% over the last 4 weeks" with how many lifts are progressing, the same or down (median change across lifts).
- **Plateau nudge:** a lift that is "same" with 3+ days and 2+ weeks since its last new high gets "Same for 3 weeks" and a suggestion (one more rep, add 1-2 kg / 2-5 lb, or a lighter week). A lift that was not trained for 4 weeks is never flagged.
- **Better chart:** estimated max as a line with dots, best day ringed ("New best 78 kg"), with a padded range so 1 kg no longer looks huge. One sentence under it says why ("Same 60 kg as 4 weeks ago, but 8 reps became 10").
- **Progress sees every lift you logged, not only finished workouts.** The server now also reads Smart-program sessions and exercises added on their own (the phone's Gym log and the web Exercise logger) and joins them to the same lift by id or name (`server/lib/liftSources.js`). A lift logged twice on one day counts once, and a workout's own calorie entry is never double counted. The phone reloads progress after a Gym log sync; the web reloads on `ff:refresh`.
- **All time and 3 months.** The headline has a 4 weeks / 3 months / All time switch, and an opened lift shows "Since you started (12 Mar): +38%" (your first days vs your latest days, so it can go down) plus a "Show all N logged days" chart toggle. The apps now ask for 730 days of history. Plateaus still use the recent window only.
- Both apps read the same fields; an older server (no `progress`) falls back to the old up/down arrow.
- Tests: `server/test/liftSummary.unit.test.js`, `client/src/utils/liftProgress.test.js`, `src/utils/__tests__/liftView.test.ts`.


## Two workout choices (flag `workout-choices`, off by default)

- "Recommended plan" (Smart, with Classic as the quiet fallback) and "My own plan" (your plans, plus "Saved workouts"). Anyone who picked Classic stays on it until they switch.
- The planner is the Week view of the plan in use; hand-added, done and skipped days are kept. The old planner route still works (phone reminders use it).
- "Log" and "History" replace "Gym log" and "Exercise". Suggested and guided sessions are "Extra session".
- Training arcs: one in progress can be finished; `POST /api/training/programs/start` answers 409 while the flag is on (older apps show that message).
- Phone: a simple own-plan builder, saved one plan at a time (`PUT` / `DELETE /api/custom-plans/:id`). No schema change and no data migration.
- Not behind the flag: the web now reads before sending its plan list and merges plan by plan, so it cannot overwrite plans edited elsewhere.

Turning it on: deploy server and web first, ship the phone build, then create the flag (start with your own email). A web tab left open from before the deploy should be reloaded before anyone builds plans on the phone.
To turn it off: disable the flag. Plans and choices stay.

## Steps are never deducted (v86)
Removed the "steps - N already in the workout" deduction: stepOverlapKcal() now always returns 0, so activity = workout kcal + step kcal in full on every screen, the server summary and widgets. Tests updated.
