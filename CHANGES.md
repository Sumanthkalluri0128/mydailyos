# v86: workout progress verdicts (progressing / same / down), plateau nudge, estimated-max chart

- **Every lift now says whether you are progressing.** Best estimated max of the last 4 weeks vs the 4 weeks before: more than 2.5% higher = Progressing, within 2.5% = Same, lower = Down. Extra reps count (60 kg x 8 -> x 10 is +5%), and an assisted machine with less help counts as better. Under 2 days in either window it says "Need N more days" or "Building history" instead of guessing. (`server/lib/liftSummary.js`: `progress` on each lift, `overview` on the response of `GET /api/lifts/summary`.)
- **Headline at the top of History:** "Your strength ▲ +4% over the last 4 weeks" with how many lifts are progressing, the same or down (median change across lifts).
- **Plateau nudge:** a lift that is "same" with 3+ days and 2+ weeks since its last new high gets "Same for 3 weeks" and a suggestion (one more rep, add 1-2 kg / 2-5 lb, or a lighter week). A lift that was not trained for 4 weeks is never flagged.
- **Better chart:** estimated max as a line with dots, best day ringed ("New best 78 kg"), with a padded range so 1 kg no longer looks huge. One sentence under it says why ("Same 60 kg as 4 weeks ago, but 8 reps became 10").
- Both apps read the same fields; an older server (no `progress`) falls back to the old up/down arrow.
- Tests: `server/test/liftSummary.unit.test.js`, `client/src/utils/liftProgress.test.js`, `src/utils/__tests__/liftView.test.ts`.

