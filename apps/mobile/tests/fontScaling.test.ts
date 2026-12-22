import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from '@jest/globals';

const SRC = join(__dirname, '..', 'src');

function sources(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) {
        out.push({ file: relative(SRC, path), text: readFileSync(path, 'utf8') });
      }
    }
  };
  walk(SRC);
  return out;
}

/** Files matching `pattern`, with the number of matches. */
function matches(pattern: RegExp): Record<string, number> {
  const found: Record<string, number> = {};
  for (const { file, text } of sources()) {
    const n = text.match(new RegExp(pattern, 'g'))?.length ?? 0;
    if (n > 0) found[file] = n;
  }
  return found;
}

/**
 * The audit of text that doesn't simply follow the phone's text size. Every exception is listed
 * here with its reason, so a new one has to be argued for.
 */
describe('text follows the system text size', () => {
  it('never turns font scaling off', () => {
    expect(matches(/allowFontScaling\s*[=:]\s*\{?\s*false/)).toEqual({});
  });

  it('caps growth only in the trip guidance, through guidanceSizes', () => {
    // A literal cap would skip the screen-size logic; the guidance components take theirs from
    // `guidanceSizes`, which caps each role at what the map pane has room for.
    expect(matches(/maxFontSizeMultiplier=\{\s*\d/)).toEqual({});
    expect(Object.keys(matches(/maxFontSizeMultiplier/)).sort()).toEqual(
      [
        'alerts/AlertCard.tsx',
        // The credits, on the trip map only: grown without a limit they would push the speed
        // sign and the camera alert off a small phone. NavMap passes the cap from guidanceSizes.
        'map/overlays.tsx',
        'nav/NavMap.tsx',
        // The CarPlay map: its sign and credit are sized for the car's display, not the phone.
        'carplay/CarPlayMap.tsx',
        'carplay/mapLayout.ts',
        'nav/ManeuverBanner.tsx',
        'nav/SpeedLimitSign.tsx',
        'nav/TripBar.tsx',
        'nav/guidanceSizes.ts',
      ].sort(),
    );
  });

  it('sets literal font sizes only where listed (they still scale)', () => {
    expect(matches(/fontSize:\s*\d/)).toEqual({
      // The type ramp every other text uses.
      'theme/tokens.ts': 7,
      // The OpenStreetMap credit on the map; scales with the system size like any text.
      'map/overlays.tsx': 1,
    });
  });

  it('leaves map symbol text at a fixed size, inside its marker', () => {
    // MapLibre draws these into the map, outside React Native's text scaling. Each is a short
    // label inside a fixed-size marker (a cluster's count, the parking "P", a stop's number) that would spill out
    // if it grew; the cameras, the parking spot and the stops are also listed and named outside the
    // map.
    expect(matches(/'text-size'/)).toEqual({
      'map/styles.ts': 1,
      'map/ParkingLayer.tsx': 1,
      'map/StopsLayer.tsx': 1,
    });
  });
});
