# FlexFit Backend

Express + MongoDB + JWT authentication API.

## Local development

```bash
npm install
npm run dev
```

Create `.env` from `.env.example` and set:

```env
MONGO_URI=your-mongodb-uri
JWT_SECRET=your-long-random-secret
CLIENT_URL=http://localhost:5173
```

## Tests

```bash
cd mydailyos-web/server
npm install
npm test
```

About 110 of the tests (14 files that use `test/helpers/mongo.js`: the `*.integration.test.js` files and `restoreDrill.test.js`) need a real MongoDB. By default they start `mongodb-memory-server`, which downloads `mongod` the first time. On a machine that cannot download it (a sandbox, a locked-down network) point them at a MongoDB you run yourself with `TEST_MONGO_URI`:

```bash
# 1. a throw-away MongoDB (any one of these)
docker run -d --name mdos-test-mongo -p 27099:27017 mongo:7        # Docker
mongod --dbpath /tmp/mdos-test-db --bind_ip 127.0.0.1 --port 27099   # or a mongod you already have

# 2. run the whole server suite against it
cd mydailyos-web/server
TEST_MONGO_URI=mongodb://127.0.0.1:27099 npm test

# one file only
TEST_MONGO_URI=mongodb://127.0.0.1:27099 node --test test/freshStart.integration.test.js

# stop it afterwards
docker rm -f mdos-test-mongo
```

Windows PowerShell: `$env:TEST_MONGO_URI="mongodb://127.0.0.1:27099"; npm test`

- Every test process uses its own database named `flexfit_test_<pid>` on that server (the database name in your URI is ignored), because the tests call `dropDatabase()` and `node --test` runs files in parallel. Your real databases are never touched. Still, never put the URI of production data in `TEST_MONGO_URI`.
- Without `TEST_MONGO_URI` and without `mongodb-memory-server`, the Mongo tests skip with a message instead of failing.
- The first `npm test` after this change should show every test passing except the known failures listed in [`docs/CHANGES_v88b.md`](../docs/CHANGES_v88b.md).

## Render

Use the `server` directory as the Render Root Directory.

Build Command:

```text
npm install
```

Start Command:

```text
npm start
```

Do not manually set `PORT`; Render supplies it automatically.

Required Render environment variables:

```text
MONGO_URI=your-mongodb-uri
JWT_SECRET=your-long-random-secret
CLIENT_URL=https://mydailyos.vercel.app
```

`CLIENT_URL` can contain multiple comma-separated origins if needed, for example:

```text
https://mydailyos.vercel.app,https://mydailyos-lv0ofq8hf-sumanths-projects-d0a44123.vercel.app
```

## Verification endpoints

After deployment, open:

- `/api/health` — confirms the API is running.
- `/api/version` — confirms the deployed authenticated backend version.

Authentication endpoints:

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/account/me`
- `DELETE /api/account/me`
