# Body measurements in ONE store (server, web, phone)
- Server: new HealthLog types shoulders, forearm, armL, armR, thighL, thighR, calf, bodyFat. One range per type (shared table). Measurements and body fat are one per day and update in place (older never overwrites newer). New `GET /api/health-logs/body`, `onlyIfMissing` for the migration. Trends cover all tape types. Body plan uses the shared body-fat rule and counts armL/armR/thighL/thighR as an arm / thigh reading.
- Shared `bodyTape` (synced to server, web, phone): types, ranges, mapping, body-fat estimate and rule, the entry payloads, the migration plan, the store.
- Web and phone: Health, Body plan and the Gym log Body tab use one entry helper; the Gym log reads tape and body fat from the shared store (like body weight); one-time idempotent migration of the old local values.
- Behaviour changes to know: ranges are tighter than the old Gym log (5-300 cm); "sex not set" now counts as male in the Gym log estimate (as on the server); a note alone now keeps a Gym log day.
- Tests: server +18 (no MongoDB needed), web +5, phone +12 (+1 changed). Mongo-backed server tests (133) cannot run without MongoDB.
