# Deploy order: server first, then web, then the phone app

Newer apps rely on fields and rules the newer server sends (v88: apiLevel 62: email verification, the safe calorie floor, the 18+ sign-up flag,
`X-Local-Date`, companion ids). An old server never crashes the phone (new fields are optional), but people would not get the fixes, and an OLD
server would accept things the new apps no longer expect.

1. Deploy `mydailyos-web/server` (Render). Back up the database first if this release has a migration (v88 migrates saved companion ids at boot).
2. Check it: `node tools/checkServerReady.mjs https://YOUR-SERVER 62` must print READY. A free host can take a minute to wake.
3. Deploy the web client (Vercel).
4. Only then build and release the phone app (`eas build --profile production`, then submit).
5. On a real phone with the new server, run `docs/MANUAL_TEST_CHECKLIST.md` (and `docs/PHONE_PREVIEW_CHECKLIST.md` for an EAS preview build).
6. Multi-instance hosting: set `RATE_LIMIT_STORE=mongo` (see `README.md`).
