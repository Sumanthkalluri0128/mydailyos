# Muscle focus history consistency fix v6

## What changed
- Separated the three muscle states in the history report:
  - **Primary focus**: regions assigned primary muscle work; these appear in the red progress rows.
  - **Secondary involvement**: groups that appear only as helper/secondary muscles; these remain amber on the anatomy figure and are now listed separately.
  - **Not worked**: groups with no primary or secondary region involvement; these remain grey on the figure and are listed separately.
- Corrected the former `untrained` calculation, which had treated "no primary work" as "not trained" even when the figure showed a region in amber.
- Updated the same report logic in the web client, shared web package, and FlexFit Mobile.
- Updated web and mobile history copy so the red progress bars are explicitly described as primary/main-target sets.
- Preserved exercise-to-muscle rules, all 24 region IDs, existing workout data, and highlight colours.

## Validation
- Web muscle mapping + progress tests: 25 passed.
- Full web test suite: 427 passed, 4 unrelated existing failures, 1 skipped.
- Mobile muscle-report and muscle-map TypeScript utilities compiled successfully; runtime sample produced matching primary, secondary-only, and not-worked groups.
- Mobile Jest tests were not run because Jest dependencies are not installed in the supplied archive.
- Full web and native app builds were not run because application dependencies are not installed in the supplied archives.
