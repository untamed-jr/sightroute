# Sightroute brand

The mark is a soft teal shield holding an almond eye. The shield stands for privacy, the eye for sight: seeing what's on your route. A winding white road rises from the shield's point, crosses the eye's lower lid and ends as a white navigation arrow for the pupil, so the road and the arrow stand for navigation. It is built only from filled shapes, with no hairlines or strokes, so it holds up from a 16 px favicon to a 1024 px store icon.

The mark has two geometries:

- **On dark backgrounds** (`logo-mark.svg`, the app icons, the splash) the eye is a cut-out that shows the background, and the road widens until it runs off the shield's point, so the point itself is white.
- **On light backgrounds and in one colour** (`logo-mark-on-light.svg`, `logo-mark-mono.svg`, `logo.svg`) a teal border keeps the point, so the shield's outline stays whole against white. On light the eye is filled with Ink; in one colour the eye and road are cut out and the arrow stays solid in the eye.

## Files

| File                           | Use                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `logo-mark.svg`                | The mark on dark backgrounds (the road runs off the shield's point). Primary.                                         |
| `logo-mark-on-light.svg`       | The mark on light backgrounds (Ink eye; a teal border keeps the shield's point).                                      |
| `logo-mark-mono.svg`           | One colour, `currentColor`; the eye and road are cut out. For single-ink printing, watermarks and inline SVG.         |
| `logo-mark-small.svg`          | For 48 px and below; the favicon uses it. Currently the same shape as `logo-mark.svg`, which stays clear at 16 px.    |
| `wordmark.svg`                 | "Sightroute" in light text for dark backgrounds. The dot of the i is teal.                                            |
| `wordmark-on-light.svg`        | Dark text for light backgrounds.                                                                                      |
| `logo-horizontal.svg`          | The shield and the wordmark side by side, for dark backgrounds. Primary lockup.                                       |
| `logo-horizontal-on-light.svg` | The lockup for light backgrounds.                                                                                     |
| `logo.svg`                     | The lockup in teal only, the mark in its one-colour form. Works on light and dark, so it suits the README and GitHub. |
| `icon/*.svg`                   | Sources for the app icons, splash, favicon and social card. Rendered to PNG by a script.                              |
| `source/`                      | The generator. Every SVG above is written by it; do not hand-edit the outputs.                                        |

## Colours

| Name  | Hex       | Use                                                                       |
| ----- | --------- | ------------------------------------------------------------------------- |
| Teal  | `#1F8A70` | The one accent. The shield, the i-dot, large fills and icons.             |
| Ink   | `#0B0F14` | Dark background, the dark theme, dark text, the eye on light backgrounds. |
| Paper | `#F4F7F9` | Text on Ink.                                                              |
| White | `#FFFFFF` | The road and arrow in the mark; light background.                         |

Teal is a brand colour, not a text colour. It has 4.5:1 contrast on Ink and 4.3:1 on White, which is too low for body text or links on light backgrounds. For text use these tints (WCAG AA verified):

| Name        | Hex       | Contrast       | Use                                              |
| ----------- | --------- | -------------- | ------------------------------------------------ |
| Teal text   | `#17705B` | 6.0:1 on White | Links, buttons and accents on light backgrounds. |
| Teal bright | `#3CC79E` | 9.0:1 on Ink   | Links, buttons and accents on dark backgrounds.  |

The app's camera colours (plate readers `#F2641F`/`#FFB020`, speed `#6D4AFF`/`#A78BFA`, red-light `#D92D2D`/`#FF5C6C`, Daylight/Night drive) belong to the map and alerts, not the brand. Keep them out of logos.

## Clear space and size

- **Clear space:** keep empty space around the mark and the lockups equal to a third of the shield's height on every side. No text, edges or other logos inside it.
- **Minimum size:** the mark 24 px wide (use `logo-mark-small.svg` below 48 px; the favicon already does); the horizontal lockup 120 px wide.
- **App icon:** the dark-background mark sits on Ink, centred. iOS rounds the corners itself, so the source is a full square. Android's adaptive foreground and splash keep the whole shield inside the 66/108 safe circle, so no launcher mask crops it. The Android themed (monochrome) icon is the one-colour mark.

## Do

- Use the files as they are, at their proportions.
- Put the mark on Ink, White or a flat photo area dark or light enough to keep the shield's edge distinct. Use the dark-background files on dark, the light ones on light.
- Use `logo.svg` where you can't know the background colour.

## Don't

- Recolour the shield, the eye, the road or the arrow, add gradients, outlines, shadows or glows, or rotate or stretch the mark.
- Redraw the shield: don't make it pointier, add a crest, stars, a star-shaped or police-style badge, or put the mark inside a second shield or a map pin.
- Separate the parts or straighten the road: the eye stays inside the shield, and the winding road always rises from the point into the eye and ends as the arrow.
- Mix the two geometries: no run-off-the-point road or see-through eye on light backgrounds, where the shield would lose its point.
- Retype the wordmark in another font or change its letter spacing.
- Use "Flock", "DeFlock" or any other company's mark in or next to the logo. Sightroute is independent and works with public OpenStreetMap data.
- Pair the logo with copy about evading police or enforcement. The brand is about privacy and awareness.

## Typography

- The wordmark is Inter Display SemiBold, converted to outlines, so no font is needed to display it. Inter is by Rasmus Andersson, under the SIL Open Font License 1.1.
- The website uses the system font stack (no web fonts are loaded).

## Regenerating

```sh
npm ci                             # installs polygon-clipping, which the geometry needs
node brand/source/build-svgs.mjs   # writes every SVG in brand/ and brand/icon/
node scripts/render-icons.mjs      # renders apps/mobile/assets/*.png and site/assets/*.png
```

The shape-coded camera pins (Settings → Accessibility) are app assets, not brand marks, but are made the same way:

```sh
node brand/source/build-pins.mjs        # writes brand/pins/*.svg and brand/pins/shapes.json
node scripts/render-icons.mjs --pins    # renders apps/mobile/assets/pins/*.png at @1x, @2x, @3x
```

Plate readers are a rounded square, speed cameras a circle and red-light cameras a diamond, each in its camera colour inside the pin ring. `apps/mobile/src/map/pinShapes.ts` holds the same geometry for the in-app badges; a test checks it against `shapes.json` and the PNGs against the theme colours.

`render-icons.mjs` checks its own output: exact pixel sizes, an opaque RGB iOS icon with no alpha channel, a solid Android background, and the Android foreground, monochrome and splash marks inside the safe circle. It exits non-zero if a check fails.

- The mark's geometry lives in `source/mark-geometry.mjs` (shield, eye, arrow, road), in a 1024 px design space. The shapes are combined with the `polygon-clipping` package (a root devDependency, so run `npm ci` first) using the helpers in `source/geometry.mjs`.
- The wordmark and social-card tagline outlines are stored in `source/*-glyphs.json`. To change the text, rerun `source/outline-wordmark.py` (needs Python with `fonttools` and `uharfbuzz`, which shape the text with kerning):

```sh
python3 brand/source/outline-wordmark.py /path/to/InterDisplay-SemiBold.otf Sightroute brand/source/wordmark-glyphs.json -10
```

The last argument is the tracking in font units.
