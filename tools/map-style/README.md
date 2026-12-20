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
- It recolors land, water, parks, airports, buildings, roads, boundaries and labels from the
  palette for each look, widens roads in Night drive, and sets the light for the 3D buildings.
- Tiles, glyphs and sprites still come only from `tiles.openfreemap.org`.

`apps/mobile/tests/mapStyles.test.tsx` checks both outputs against MapLibre's style spec, so a bad
paint property fails the tests instead of blanking the map.

## When OpenFreeMap changes Liberty

`liberty.json` is pinned so the looks only change when we choose. OpenFreeMap may later rename
layers, move its sprite or glyph URLs, or retire an old sprite version. To pick up a new Liberty:

1. Download it over the old copy, keeping it as OpenFreeMap serves it (`.prettierignore` skips it):

   ```sh
   curl -fsS https://tiles.openfreemap.org/styles/liberty -o tools/map-style/liberty.json
   ```

2. Run `npm run map-style`, then `npm test --workspace @sightroute/mobile`.
3. Read the diff of the generated styles. The rules match layers by id, so a renamed or new layer
   keeps Liberty's own colors: look for colors that aren't in the palettes, and add a rule for
   them.
4. Check both looks on a phone or simulator, light and dark, zoomed out and in, and in 3D.
5. Retake the store screenshots if the map looks different (`store/screenshots.md`).
