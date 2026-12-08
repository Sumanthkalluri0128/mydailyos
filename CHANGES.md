# v88.1.0 — v88 follow-ups: shared rate limits, Set a password, CSV file import, multi-instance tests, docs
Server 1072 tests (real MongoDB), web 508, phone 916, `tsc` 0 errors, phone ESLint 0 errors (547 warnings), web oxlint 0 errors (184), `npm audit` 0 (server, web), Android Metro bundle builds. apiLevel stays 62.
**Server:** optional MongoDB rate-limit store (`RATE_LIMIT_STORE=mongo`, atomic upsert + TTL; memory stays the default; falls back to memory if the database call fails). Scheduler wiring moved to `lib/schedulers.js` (same behaviour) and proven with real processes: one instance runs a tick, expired leases are taken over, SIGTERM lets a running request finish. New `POST /api/account/set-password/request` and `/set-password` (emailed code) for Google accounts; `/me` returns `hasPassword` and `googleLinked`; `User.passwordIsPlaceholder`. `HttpError` can carry a stable `code` (+ `params`): sign-up/sign-in, calorie floor and all validators are tagged (apps can translate; `message` stays English).
**Bug fixes:** web and phone ignored the new token `change-password` returns, so changing a password signed that device out; both now keep it. The web delete screen `AccountPage.jsx` (unused, sent no password) was removed. `checkServerReady` copies had drifted (apiLevel 60 vs 62).
**Phone:** "Choose file" CSV import hardened and tested (cancel, over 3 MB with or without a reported size, empty, binary, not-CSV, read errors, BOM); "Set a password" card; `ApiError.code` / `.params`.
**Web:** "Set a password" card; 513 whole-sentence strings from 20 screens moved into `client/src/i18n/ui-en.json` (English only for now; each file was checked to reverse exactly to its original; sentences that share a line with a value were left alone); guard tests for translation keys.
**Docs and tooling:** README rewritten (one current how-to, config tables, deploy order; old notes in `docs/README_HISTORY_v33_v64.md`), `render.yaml` / `.env.example` document `RATE_LIMIT_STORE`, `HEALTH_DETAIL_KEY`, `VITE_SENTRY_DSN`, the preview-build rule and verified-admin rule; `docs/TRANSLATION_REVIEW.md` (generated), `docs/LAWYER_CHECKLIST.md`, `docs/PHONE_PREVIEW_CHECKLIST.md`; `checkToolTwins.mjs` in CI; privacy policy line about Google-only deletion updated (contact email is STILL the placeholder).
**Not done / not verified:** see HANDOFF_v88_1.md (web e2e and browser checks, real devices, EAS, Google OAuth, contact email, mobile lint warnings, server-side messages beyond the tagged ones).

# v88.0.0 — security, safety and store-readiness review (web + server + phone)
Fixes for "Code Review: MyDailyOS Web and FlexFit Mobile (v87d)". Server 1051 tests, web 502, phone 905 (all green, real MongoDB), `tsc` 0 errors, ESLint / oxlint 0 errors.
**Health safety:** a typed calorie target is raised to the safe floor and flagged; under 18 never gets a deficit (maintenance, 1,600 kcal floor); believable age / height / weight bounds; 18+ confirmation at sign-up.
**Security:** email verification (verified-only weekly / backup email, admin, Google linking); Google takes over an UNVERIFIED account safely; PKCE one-time-code Google hand-over (web + phone); OAuth state bound to the browser; backup link = confirm page + POST + single use + 12 h; account deletion needs the password; deleted accounts' tokens are dead; logout revokes the token; sliding sessions (X-Refreshed-Token); pinned JWT algorithm; purpose tokens (unsubscribe / download) can no longer sign anyone in; SSRF guard rewritten (byte-level IPv6, pinned DNS lookup); per-account login limit, recovery limiters that cannot lock a victim out; CORS no localhost in production; /api/health hides mail / Google setup; graceful SIGTERM; schedulers use a MongoDB lease.
**Data loss:** the offline queue is serialized (Web Locks) and a replay removes only what it settled; an edit made while its create is in flight is kept.
**Product:** request-aware "today" (X-Local-Date); food PUT keeps untouched micros / units; atomic, capped favourites; search builds the full shape only for results; PDF report uses embedded Noto fonts (Telugu, Hindi, Tamil, rupee, degrees); caches bounded; lazy-loaded languages (bundle 535 -> 464 kB); web Sentry wired (opt-in); dev server never falls back to production.
**CI / build:** strict `npm ci` everywhere (phone lock fixed, `legacy-peer-deps` removed, react-dom and reanimated pinned), `npm audit` + lint in CI, e2e rate-limit test fixed, 0 vulnerabilities (server, web), phone high / critical cleared; phone type errors, 5 stale Jest expectations and 381 lint errors resolved (4 React-Compiler advisory rule families are warnings).
**Compliance:** privacy policy rewritten from what the code does; Android: RECORD_AUDIO and SYSTEM_ALERT_WINDOW blocked, allowBackup off, stale debug-signed android/ removed, preview EAS profile never touches production; all third-party character art, names and widget copy replaced by 9 ORIGINAL generated companions (saved ids migrate at boot). apiLevel 62.
**Still open:** see HANDOFF_v88.md.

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


## Steps are never deducted (v86)
Removed the "steps - N already in the workout" deduction: stepOverlapKcal() now always returns 0, so activity = workout kcal + step kcal in full on every screen, the server summary and widgets. Tests updated.
