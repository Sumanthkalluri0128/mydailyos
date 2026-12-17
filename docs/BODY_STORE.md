# One store for body measurements

Tape measurements and body fat live in ONE place: the server's `HealthLog`. Body weight already comes from the main Weight page (`mainWeight`); tape now works the same way (`mainTape`).

## Types and ranges (one table: `packages/shared/src/bodyTape.js`, synced to server, web and phone)
| Type | Gym log site | Range |
|---|---|---|
| neck, shoulders, chest, waist, hips, forearm, calf | same names | neck 20-70, shoulders 60-200, chest 50-200, waist 40-200, hips 50-200, forearm 10-60, calf 15-70 cm |
| armL, armR | bicepL, bicepR | 10-80 cm |
| thighL, thighR | thighL, thighR | 20-120 cm |
| arm, thigh | (none: side not set, older entries and Body plan prompts) | 10-80 / 20-120 cm |
| bodyFat | body fat | 2-70 % |

The server (`routes/healthRoutes.js`) enforces the table; the entry screens pre-check with the same table (`parseTape`).

## Rules
- One reading per person, type and day. Saving again that day **updates** it (`lib/tapeWrite.js`). An older `measuredAt` never overwrites a newer one (an offline phone sending late). Older rows that already have several entries for a day are left alone: the newest is read and updated.
- Body fat is one entry type. ONE answer everywhere (`bodyFatFrom`): the logged value, unless the tape estimate rests on a newer waist / neck (/ hips) reading. The body plan falls back to the BMI estimate (Deurenberg) when there is neither. One formula (`navyBodyFat`); sex not set counts as male.
- `GET /api/health-logs/body` returns every tape type and body fat (the Gym log reads this). `POST /api/health-logs` takes `onlyIfMissing: true` (used only by the migration).
- The Gym log Body tab no longer stores tape or body fat; it keeps only the day's note. Goals (targets per site) stay in the Gym log.
- One entry helper: shared logic in `bodyTape` (`buildTapeWrites`), `useTapeEntry` + `TapeFields` + `TapeEntry` in `components/TapeEntry.(jsx|tsx)`, saving in `utils/tapeEntry`. Used by Health, Body plan and the Gym log Body tab on web and phone.

## One-time migration (`utils/tapeMigration`, both apps)
Each Gym log record that still holds tape or body fat is posted with `onlyIfMissing` and the id `gymtape:<recordId>:<type>`. A value already in the shared store is never changed (counted as "differs"); out-of-range values are skipped (they stay in the Gym log). Nothing is deleted from the Gym log data. Done record ids are remembered per account, so a record that arrives later (backup restore, another device) is moved too. Running it twice, or on two devices, adds nothing. Until it has finished AND the shared readings have loaded, the old local values still show.

## Known limits
- Deleting a Gym log day removes only its note and unmoved data. Delete a measurement on the Health page.
- If someone deletes a migrated reading on the Health page and another device later migrates the same record for the first time, the reading comes back once.
- The Gym log keeps its own sex and height (gym profile), used for its body-fat estimate; the server uses the main profile. Same formula, but different inputs if they differ.

## Tests
Server `test/bodyTape.unit.test.js`, `test/bodyStore.unit.test.js` (real routers, fake database: no MongoDB needed). Web `src/utils/bodyTape.test.js`. Phone `src/utils/__tests__/bodyTape.test.ts`.

## Manual checks
1. Gym log -> Body: type a waist, Save. Health -> Waist shows it (today). Body plan no longer asks for waist.
2. Health -> Waist: type another value the same day. Gym log -> Body shows the new one; Health shows ONE row for the day.
3. Type neck + waist: Body plan body fat says "tape" and equals the Gym log "Where you are now" figure.
4. Log body fat 18 (Gym log or Health -> Body fat): Body plan and Gym log both say 18 % (logged).
5. Airplane mode: save a waist (phone or web). It shows at once with "will sync". Go online: it appears once on Health, no duplicate.
6. Old data: a device with old Gym log tape opens the app online: values appear on Health (once), and a second app start changes nothing.
