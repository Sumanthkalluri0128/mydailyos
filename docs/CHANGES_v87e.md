# v87e — loading speed and phone/web sync

## Why it was slow
- Opening Home started 30+ requests at once (cards, prefetch, background jobs) at a small server; Android only sends 5 at a time and each request's timer was already running while it waited, so Home's own request was often cut off at 6 s and thrown away.
- Home re-rendered on every step-sensor event, on every sync start/end and on every background read, and each step also sent a coach request.
- Eight compute-only POSTs (next-step, entry-check, foods/parse, ...) were counted as writes and wiped the server's cached summaries every time.

## Why the apps disagreed
- A read that fell back to its saved copy after 6 s was never asked again, in either app (the late answer was discarded).
- Gym sends gave up silently when the server was asleep (no retry).
- Neither app noticed a change made on the other while both were open.
- The day's first profile read could change today's target without clearing the server cache.

## Server (mydailyos-web/server)
- lib/userCache.js: READ_ONLY_POSTS no longer bump the cache; versionOf(); GET /api/sync/version (routes/syncRoutes.js).
- app.js: Cache-Control: no-store on /api. lib/dailyCoachData.js: bump when the stored activity level changes.
- test/syncVersion.integration.test.js (6 tests).

## Phone (flexfit-mobile)
- config/requestGate.ts + api.ts: 4 reads at once, timer starts when sent, identical reads shared (each caller gets a copy), `quiet` background reads, own writes counted.
- utils/savedRace.ts + offline.ts: saved copy after 6 s, request keeps going, late answer saved then screens updated; offline -> saved at once; write queue kept in memory.
- utils/syncVersion.ts + offline.ts: checks /api/sync/version every 30 s while open; reload after server wakes; prefetch moved to 45 s after launch, two at a time.
- app/(tabs)/index.tsx: secondary cards mount after Home's own request; stylesheet memoized; reloads when a late answer lands. app/_layout.tsx: HC/gym/record sync start after first draw.
- useSyncSignals() for screens (no re-render on sync/refresh busy changes). nextStep.ts: settle 1.2 s, steps in 500 bands, no repeats. useSteps.ts: sensor updates applied every 2 s.
- hcSync.ts: unchanged Health Connect values are not re-sent. gym runners: retry with 15 s .. 5 min waits (temporary failures only) and pull on remote change.
- Tests: loadingAndSync.test.ts, apiLoading.test.ts (23 tests).

## Web (mydailyos-web/client)
- config/api.js: same saved-copy race, own-write counting, 30 s change check (fires ff:refresh), reload after the server wakes. utils/savedRace.js, syncVersion.js, retryBackoff.js; gym runners retry and pull on ff:refresh. 7 new tests.

## Test results
Server 1014/1019, phone 900/905, web 493/493. The 5 + 5 failures are the same as before any change (outdated calorie/number expectations, a 401, a 429).
