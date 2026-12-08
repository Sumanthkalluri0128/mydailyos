# MyDailyOS / FlexFit

Food, weight, training and a daily/weekly coach. Three parts that share one account system and one API:

- `client/` React + Vite web app (deploys to Vercel)
- `server/` Node + Express + MongoDB API (deploys to Render; see `render.yaml`)
- `../flexfit-mobile/` Expo (SDK 57) phone app, built with EAS

Release notes: `CHANGES.md` (older notes: `docs/README_HISTORY_v33_v64.md`). Open items: `HANDOFF_v88.md`.

## Run it locally
```bash
cd server && cp .env.example .env     # fill MONGO_URI and JWT_SECRET, then:
npm ci && npm start                   # http://127.0.0.1:5001
cd ../client && echo "API_URL=http://127.0.0.1:5001" > .env.local && npm ci && npm run dev
```
Tests: `cd server && npm test` (needs a MongoDB: it starts `mongodb-memory-server`, or set `TEST_MONGO_URI` to a throw-away database), `cd client && npm test`, `cd ../flexfit-mobile && npx jest`.

## Configuration
Set secrets only in the host's environment (never commit a real `.env`). Everything below is optional unless marked required.

### Server (Render, `server/.env.example` has the full list)
| Variable | Purpose | Default |
|---|---|---|
| `MONGO_URI` | **required** MongoDB connection string | none |
| `JWT_SECRET` | **required** long random secret for sign-in tokens | none |
| `CLIENT_URL` | **required** web origin(s) allowed by CORS and used in email links | none |
| `ADMIN_EMAILS` | comma-separated admin addresses. Since v88 the account must also have a **verified** email (it entered the emailed code); an unverified account with that address is not an admin | nobody is admin |
| `HEALTH_DETAIL_KEY` | if set, `GET /api/health` adds `mail` and `google` setup detail only when the request sends header `x-health-key: <this value>` (`scripts/check-deploy.js` does this when the same variable is in your shell). Use a long random string. Without it the public health check reveals no setup detail | unset |
| `RATE_LIMIT_STORE` | `memory` or `mongo`. With `memory` each server process counts on its own, so N instances allow N times the limit. `mongo` keeps counts in the `ratelimits` collection (one atomic upsert per request, a TTL index clears old windows) so all instances share one count. If the database call fails, that request is counted in memory instead (fail open) | `memory` |
| `GMAIL_REFRESH_TOKEN`, `BREVO_API_KEY`, `MAIL_FROM`, `SMTP_URL` | email providers (see `server/.env.example`) | none: dev prints codes to the log |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | "Continue with Google" | off |
| `SENTRY_DSN` | server error reporting (needs the optional `@sentry/node`) | off |
| `KEEP_AWAKE`, `SEED_FOODS`, `SEED_ACTIVITIES`, `BOOT_FORCE` | see the comments in `render.yaml` | on / on / on / off |
| `AUTH_LIMITS_SCALE` | **tests only**: multiplies the sign-in limits. Never set it in production | 1 |

### Web (Vercel build-time variables)
| Variable | Purpose |
|---|---|
| `API_URL` | the API address (NOT `VITE_API_URL`). A dev server without it talks to `http://127.0.0.1:5001`; only a production build falls back to the hosted API |
| `VITE_SENTRY_DSN` | opt-in browser error reporting; does nothing unless set when the site is built |
| `VITE_COOKIE_AUTH` | `1` keeps the sign-in token in an httpOnly cookie (see `docs/COOKIE_AUTH.md`). Off by default, in which case the token is in `localStorage` |

### Phone (EAS)
| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_API_URL` | the API address. The `production` profile in `eas.json` sets the live server |
| `EXPO_PUBLIC_APP_ENV` | `preview` or `production`. A **preview** build has **no default server**: it refuses to talk to the live API until you give it a staging URL, e.g. `eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://YOUR-STAGING-API --visibility plaintext` |

## Deploy order (every release)
1. **Server first** (`mydailyos-web/server`, Render). Wait for it to wake, then run `node tools/checkServerReady.mjs https://YOUR-API 62`. It must print READY (the API level the v88 apps need is 62).
2. **Web second** (Vercel). It needs the new server, never the other way round.
3. **Phone last** (EAS build, then store release), only after step 1 printed READY.
4. Before a store submission run `node tools/checkStoreReady.mjs` (it stays red until the privacy-policy contact email is real).

More detail: `docs/DEPLOY_ORDER.md`, `docs/DEPLOY_GUIDE.md`, `docs/MANUAL_TEST_CHECKLIST.md`.

## Checking a deployment
`GET /api/health` (liveness, `version`, `apiLevel`, `db`) and `GET /api/version`. If `version` is old, the host has not finished deploying. Unknown `/api/*` paths return JSON, never HTML.

## Multiple server instances
Safe to run more than one: weekly jobs take a MongoDB lease so only one instance runs a tick, and SIGTERM lets in-flight requests finish. Set `RATE_LIMIT_STORE=mongo` so rate limits are shared too.
