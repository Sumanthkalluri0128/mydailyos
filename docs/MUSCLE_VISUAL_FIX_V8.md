# Muscle colours v8

## What was wrong
- Main (pink-red #F20D4F) and secondary (amber #FFA000) were both warm hues painted over grey artwork, so they looked alike.
- Main was drawn at 48% opacity and secondary at 42%, so the main muscle looked washed out, as light as the secondary one.

## What changed
- Main muscle: vivid red `#FF1E4D`, 90% opacity (solid, strongest).
- Secondary muscle: blue `#1EA7FF`, 50% opacity (clearly lighter and a different hue). Red vs blue is also easy to tell apart for colour-blind users.
- Legend dots, chips, bars, captions and the week strip use the same new colours on web and mobile.
- New test `bodyFigure.contrast.test` fails if main is ever less opaque than secondary, or the two hues get close.

## Not changed
- The pre-rendered per-exercise images in `assets/muscles` / `public/muscles` keep their old colours (they are baked images).

