# Muscle colours v9

Requested change: swap the main and secondary colours, and show "not worked" muscles in a skin colour.

- Main muscle: blue `#1EA7FF`, 90% opacity (strongest).
- Secondary muscle: red `#FF1E4D`, 60% opacity.
- Not worked: skin tone `#E0A582`, 50% opacity. Muscles that were not trained are now tinted on the figure (before, they were plain grey artwork), and the "Not worked" legend dot uses the same skin colour.
- Legend, chips, bars, captions and the week strip follow the new colours on web and mobile.
- Tests updated (`bodyFigure.contrast.test` now checks blue main, red secondary, skin for not worked, and main stronger than secondary).
- The baked per-exercise images (`assets/muscles`, `public/muscles`) are unchanged.
