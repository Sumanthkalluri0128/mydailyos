# Muscle focus visual update v5

## What changed
- Increased the main-muscle overlay to vivid red `#F20D4F` at 48% opacity.
- Increased the secondary-muscle overlay to bright amber `#FFA000` at 42% opacity, so helper regions are visibly distinct from unworked grey anatomy.
- Removed path strokes from the overlay. This avoids bright seams/stripes where nearby SVG muscle contours meet while retaining the original shaded muscle texture.
- Updated legends across web screens to label the orange regions explicitly as **Secondary muscle** and use the same colours as the body figure.
- Applied matching changes to the web and mobile renderers; exercise-to-muscle mapping and all 24 region IDs are unchanged.

## Validation
- Web visual renderer tests: 2 passed.
- Web muscle mapping tests: 15 passed.
- Mobile body figure utility: TypeScript compile passed and runtime colour/opacity checks passed.
- Full app builds were not run because project dependencies are not installed in the supplied source folders.
