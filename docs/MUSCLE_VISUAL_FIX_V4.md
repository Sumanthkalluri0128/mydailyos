# Muscle focus visual fix v4

This update replaces the blurred heat-spot overlay with filled SVG contours aligned to the shared 960 x 1000 shaded male front/back anatomy artwork.

## Changes
- Keeps the approved faceless, shaded male anatomy artwork.
- Uses the same 24 exercise-to-muscle region IDs; exercise mapping and workout history calculations are unchanged.
- Highlights primary regions in muted coral red and helper regions in muted amber. Fills are translucent, with no radial blur or internal outline strokes, so muscle texture remains visible.
- Adds a 72-unit top inset in the SVG viewBox so the head has breathing room under sticky page navigation.
- Reduces the web history figure to 360 CSS px maximum and places summary/progress information beside it on wide screens; stacks on tablet/mobile.
- Caps the mobile history figure at 340 px and keeps it within narrow screens.
- Keeps the roaming sticker layer hidden on the history muscle card.

## Validation
- Focused web muscle history/strip tests: 15 passed.
- Full web test suite: 424 passed, 4 failed, 1 skipped. The 4 failures are existing unrelated treadmill pace formatting, gymStoreOwner, mainWeight, and plannedStart tests.
- Mobile muscle map runtime check: all 24 IDs are represented and fill levels resolve.
- Full Expo/TypeScript build was not run because dependencies are not installed in the supplied mobile source archive.
