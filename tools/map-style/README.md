# Map styles

`build.mjs` makes the app's two bundled map styles from `liberty.json`, a pinned copy of
OpenFreeMap's [Liberty](https://tiles.openfreemap.org/styles/liberty) style:

- `apps/mobile/assets/map/daylight.json`: Daylight, the light look.
- `apps/mobile/assets/map/night.json`: Night drive, the dark look.

Regenerate them from the repo root:

```sh
npm run map-style
```

Commit the generated JSON with the change that caused it. Don't edit it by hand: change the
palettes or rules in `build.mjs` instead.

## What the script changes

- It removes layers the app doesn't draw: Natural Earth relief, area hatching, one-way arrows and
  every `poi_*` layer (the app draws its own camera pins). Sources left unused are dropped too.
- It recolors land, water, parks, buildings, roads, boundaries and labels from the palette for each
  look, widens roads in Night drive, and sets the light for the 3D buildings.
- Tiles, glyphs and sprites still come only from `tiles.openfreemap.org`.

`apps/mobile/tests/mapStyles.test.tsx` checks both outputs against MapLibre's style spec, so a bad
paint property fails the tests instead of blanking the map.
