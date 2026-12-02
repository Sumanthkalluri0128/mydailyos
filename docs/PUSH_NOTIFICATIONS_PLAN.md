# Push notifications: design only (nothing here is built yet)

Goal: task, medicine and water reminders that arrive when the app is closed, on the phone and in the browser. This is a plan for approval.

## What exists today
- The phone schedules **local** reminders (task times). They need the app to have re-synced, which v84 now does when the app returns to the foreground. They cannot react to something done on the web.
- The website has no way to remind you when the tab is closed.

## Proposed design
1. **Device registration.** New collection `PushDevice { userId, kind: 'expo'|'web', token | subscription, tz, createdAt, lastSeenAt, failCount }`. `POST /api/push/register` and `DELETE /api/push/register` (on sign-out). One user may have several devices. Tokens unused for 60 days, or failing 3 times, are deleted.
2. **Phone (Expo push).** Ask permission, get the Expo push token, register it. Server sends through the Expo push API (batches of up to 100, then reads receipts a few minutes later and drops `DeviceNotRegistered` tokens). Keep the local reminders as the offline fallback, and cancel a local one when the server already covers it (dedupe key = task id + date + time).
3. **Web (Web Push).** Service worker + `PushManager.subscribe` with VAPID keys (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` env vars), library `web-push`. Permission is asked only after a tap on "Remind me", never on page load. iPhone needs the site added to the Home Screen first; say so in the UI.
4. **Server scheduler.** A single tick every minute: find reminders due in the next minute in each user's own time zone (`tz` from the device), send, and write `lastSentKey` so a restart or two instances never send twice. Sources: tasks with a time (`/api/tasks/upcoming` logic), medicines (`medRoutes`), water nudges (only if behind the day's pace, max 3 a day), quiet hours (default 22:00-07:00).
5. **Settings.** One switch per kind (tasks, medicines, water) per device, and a "Send a test" button. Defaults off until the person turns them on.
6. **Privacy.** The body of a push is short and can be set to "You have a reminder" (generic) because lock screens are public. Medicine names are generic by default.

## Render free-tier limits (the real constraint)
- A free web service **sleeps after about 15 minutes with no traffic**, so an in-process timer stops and reminders go missing. Options, in order of preference:
  - **A) Render Cron Job** (paid, small) or an external free pinger (cron-job.org, GitHub Actions schedule every 5 min) calling `POST /api/push/tick` with a secret header. Free pingers also keep the service awake. Accuracy is about 1-5 minutes, not exact to the second, so say "around" in the UI.
  - **B) Upgrade the web service to the cheapest always-on plan**, then an in-process scheduler is enough.
  - Do not rely on the free plan alone.
- Free instances have 512 MB and a cold start of 30-60 s: the tick endpoint must be cheap (one indexed query on `nextDueAt`, no heavy work). Add a `nextDueAt` field to reminders so the tick never scans all users.
- Free Mongo (Atlas M0) is fine for this volume; add TTL index on sent-log.
- Expo push and Web Push are both free; Expo limits ~600 notifications/second per project, far above need.

## Risks / open questions
- Time zones and daylight saving: store the zone name, not an offset.
- Recurring tasks are created lazily (`materializeRange`): the tick must look ahead the same way.
- iOS Web Push is limited (Home Screen only). Android Chrome works in the browser.
- Needs a decision: option A or B above, and whether medicine reminders must be exact (then B).

## Rough steps after approval
1. Model + register routes + tests. 2. Expo send + receipts. 3. Tick endpoint + scheduler + dedupe + tests. 4. Phone permission and settings. 5. Web service worker, VAPID, settings. 6. Quiet hours and caps. 7. Docs and Render setup.
