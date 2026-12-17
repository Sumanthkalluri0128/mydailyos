# Muscle focus alignment fix v7

## What was wrong
The red/amber highlights were drawn from hand-placed shapes that did not match the anatomy artwork:
- **Back forearms** were about 35 px too far toward the spine, so they showed as brown strips floating beside the waist (the stripes in the screenshot).
- **Side shoulders (front)** stuck out past the shoulder onto the black background (the red blobs outside the arms).
- Front obliques, outer quads, inner quads, adductors, biceps, back traps, lats, triceps, glutes, hamstrings and calves were loose ovals that spilled past the muscle or the body edge.

## What changed
- Every one of the 24 regions was re-traced against the artwork (shapes drawn on a gridded zoom of the image). Region IDs, exercise-to-muscle rules, workout data, colours and opacities are unchanged.
- The body outline is now traced from the artwork and stored as `FIGURE.silhouette`. The highlight layer is clipped to it, so a highlight can never spill onto the black background.
- New test `bodyFigure.alignment.test` fails if any highlight is drawn away from the body.
- The shared package copy of `bodyFigure.js` is now identical to the client copy (it still had the old colours).

## Files
- web: `client/src/utils/bodyFigure.js`, `client/src/components/workout/BodyFigure.jsx`, `repo-root-packages/shared/src/bodyFigure.js`, `client/src/utils/bodyFigure.alignment.test.js`
- mobile: `src/utils/bodyFigure.ts`, `src/components/workout/BodyFigure.tsx`, `src/utils/__tests__/bodyFigure.alignment.test.ts`

## Validation
- Web: alignment, visual, muscle-map and muscle-progress tests: 30 passed.
- Rendered the figure with the data from the screenshot (core, arms, shoulders, back as main; legs, glutes, forearms as secondary; chest not worked) and checked it against the artwork.
- Mobile: Jest and the Expo build were not run (dependencies are not installed in the archive). The mobile figure data is the same file content as the web one, and the renderer uses react-native-svg `Defs` / `ClipPath`.

