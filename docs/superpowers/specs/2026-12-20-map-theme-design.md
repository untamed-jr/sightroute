# Map and app look: Daylight and Night drive

## Why

The owner didn't like the current map and screens. These use OpenFreeMap's stock "Liberty" and
"Dark" styles under teal cards. From four mockups drawn on real streets (the "Sightroute map look
options" canvas), the owner picked **Daylight** for light mode and **Night drive** for dark mode.

## Goals

- **Map.** Our own two map styles, matching the mockups:
  - **Daylight:** warm light land, white roads, yellow highways, soft 3D buildings.
  - **Night drive:** navy land, slate roads, dark 3D buildings.
- **Screens.** The app's screens match each look:
  - **Daylight:** white rounded cards and a dark navy turn banner.
  - **Night drive:** navy glass panels.
- **Route line.** Blue (#2F7BF6) in Daylight, teal (#3BE3C3) in Night drive.
- **Camera pins.** Round pins with a camera glyph. Plate readers are orange (#F2641F) in Daylight
  and glowing amber (#FFB020) in Night drive.
- **CarPlay** uses the same two map styles.

## Non-goals

- No new features or layout changes beyond restyling.
- No change to the app icon, logo or website.
- No live traffic.

## Anti-goals

- The map must not get slower or start pulling tiles from a new host. It must use the same
  OpenFreeMap vector tiles, with the style JSON bundled in the app.
- Contrast must never drop below WCAG AA anywhere.

## Constraints

- **Look switching.** The look follows the phone's light/dark setting, as today. iOS "Automatic"
  already flips it at sunset.
- **Camera type colors.** They must differ in lightness, not hue alone:
  - plate readers: orange/amber (`#F2641F` in Daylight, `#FFB020` in Night drive);
  - speed: violet (`#6D4AFF` in Daylight, `#A78BFA` in Night drive);
  - red-light: red with a white ring (`#D92D2D` in Daylight, `#FF5C6C` in Night drive).
- **Accessibility.** Dynamic Type, VoiceOver and Reduce Motion all keep working.

## Approaches

1. **Chosen: bundle two style JSONs.** Derive them from OpenFreeMap Liberty with a recolor
   script, the same one that drew the mockups, and commit the generated JSON. Restyle the theme
   tokens, `RouteCard`, the maneuver banner, the trip bar, sheets and map pins. Cheap,
   deterministic, and matches the mockups exactly.
2. Hand-author full styles from scratch. More control, but far more work and more risk of gaps.
3. Restyle at runtime with `setPaintProperty` on the stock styles. Fragile when OpenFreeMap
   changes its layer ids, and it flashes the old look on load.

## Decided by the owner

- Daylight for light mode and Night drive for dark mode.

## Calls made for the owner (check these)

- **Font.** Inter in both looks. The Night mockup used Manrope, but one font keeps the app
  consistent.
- **Accent color.** Blue (#2F7BF6) in light mode and teal (#3BE3C3) in dark mode, replacing the
  current teal everywhere in the app's screens. The app icon keeps its colors.
- **Pin colors.** Camera pin colors per type are as listed under Constraints.

## Left to the builder

Exact secondary shades, shadows and radii, within the mockups' feel. Store screenshots are
regenerated after the change.
