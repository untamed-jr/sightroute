import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';
import type { CameraType } from '@sightroute/core';

import { MAP_STYLES } from '../src/map/styles';
import {
  colors,
  pinRingColor,
  radius,
  type ColorScheme,
  type ThemeColors,
} from '../src/theme/tokens';
import { contrast } from './colorHelpers';

const SCHEMES: ColorScheme[] = ['light', 'dark'];
const TYPES: CameraType[] = ['alpr', 'speed', 'red_light'];

type Key = keyof ThemeColors;

/** Text on a background: WCAG AA for normal text. */
const TEXT_PAIRS: [Key, Key][] = [
  ['text', 'background'],
  ['textSecondary', 'background'],
  ['accentText', 'background'],
  ['text', 'surface'],
  ['textSecondary', 'surface'],
  ['accentText', 'surface'],
  ['bannerText', 'banner'],
  ['bannerSubtext', 'banner'],
];

/**
 * Text on the accent and alert fills. Button and toggle labels there are `typography.label`, 19 pt
 * bold, which WCAG counts as large text (AA 3:1). White on the Daylight blue is 4.0:1 and white
 * on the alert red 3.9:1, so small text on those fills uses `accentStrong` or `alertStrong`.
 */
const LARGE_TEXT_PAIRS: [Key, Key][] = [
  ['onAccent', 'accent'],
  ['onAlert', 'alert'],
];

describe('theme colors', () => {
  it.each(SCHEMES)('%s: text pairs meet WCAG AA (4.5:1)', (scheme) => {
    const c = colors[scheme];
    for (const [fg, bg] of TEXT_PAIRS) {
      expect({
        pair: `${fg} on ${bg}`,
        ok: contrast(c[fg] as string, c[bg] as string) >= 4.5,
      }).toEqual({ pair: `${fg} on ${bg}`, ok: true });
    }
  });

  it.each(SCHEMES)('%s: labels on accent and alert fills meet AA for large text', (scheme) => {
    const c = colors[scheme];
    for (const [fg, bg] of LARGE_TEXT_PAIRS) {
      expect(contrast(c[fg] as string, c[bg] as string)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(SCHEMES)('%s: the strong accent carries small text in onAccent', (scheme) => {
    const c = colors[scheme];
    expect(contrast(c.onAccent, c.accentStrong)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SCHEMES)('%s: the strong alert red carries small text in onAlert', (scheme) => {
    const c = colors[scheme];
    expect(contrast(c.onAlert, c.alertStrong)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SCHEMES)('%s: the map pin glyph stands out on every camera color (3:1)', (scheme) => {
    const c = colors[scheme];
    for (const type of TYPES) {
      expect({ type, ok: contrast(c.pinGlyph, c.camera[type]) >= 3 }).toEqual({ type, ok: true });
    }
  });

  it.each(SCHEMES)(
    "%s: a pin's outline stands out (3:1) at its fill or at its ring's outer edge",
    (scheme) => {
      // Shape-coded pins are read by their silhouette: the fill against its ring, or the ring
      // against the map's land color, must reach 3:1 (WCAG 1.4.11).
      const land = MAP_STYLES[scheme].layers.find((l) => l.type === 'background') as {
        paint: { 'background-color': string };
      };
      const c = colors[scheme];
      for (const type of TYPES) {
        const ring = pinRingColor(c, type);
        const edge = Math.max(
          contrast(c.camera[type], ring),
          contrast(ring, land.paint['background-color']),
        );
        expect({ type, ok: edge >= 3 }).toEqual({ type, ok: true });
      }
    },
  );

  it.each(SCHEMES)(
    '%s: ink on each camera color is the more legible of light and dark',
    (scheme) => {
      const c = colors[scheme];
      for (const type of TYPES) {
        const ratio = contrast(c.onCamera[type], c.camera[type]);
        // The cluster count is small text: AA 4.5:1.
        expect({ type, ok: ratio >= 4.5 }).toEqual({ type, ok: true });
        // White, or a near-black ink: whichever reads better on this color.
        const other = c.onCamera[type] === '#FFFFFF' ? '#111111' : '#FFFFFF';
        expect(ratio).toBeGreaterThanOrEqual(contrast(other, c.camera[type]));
      }
    },
  );

  it.each(SCHEMES)(
    '%s: the heat map ramp builds up to a color that stands out on the map',
    (scheme) => {
      const ramp = colors[scheme].heatmap;
      const land = scheme === 'light' ? '#F5F3EF' : '#0E1520';
      expect(ramp.length).toBeGreaterThanOrEqual(3);
      // Each step is more distinct from the land than the one before, the hottest clearly so.
      const ratios = ramp.map((c) => contrast(c, land));
      for (let i = 1; i < ratios.length; i++) expect(ratios[i]).toBeGreaterThan(ratios[i - 1]!);
      expect(ratios[ratios.length - 1]).toBeGreaterThanOrEqual(3);
    },
  );

  it('gives Daylight and Night drive their own heat map ramps', () => {
    expect(colors.light.heatmap).not.toEqual(colors.dark.heatmap);
  });

  it('uses the approved Daylight and Night drive values', () => {
    expect(colors.light.accent).toBe('#2F7BF6');
    expect(colors.dark.accent).toBe('#3BE3C3');
    expect(colors.light.route).toBe('#2F7BF6');
    expect(colors.dark.route).toBe('#3BE3C3');
    expect(colors.light.camera).toEqual({
      alpr: '#F2641F',
      speed: '#6D4AFF',
      red_light: '#D92D2D',
    });
    expect(colors.dark.camera).toEqual({ alpr: '#FFB020', speed: '#A78BFA', red_light: '#FF5C6C' });
    expect(colors.light.banner).toBe('#14213D');
    expect(colors.dark.pinRing).toBe('#1B2230');
    expect(colors.light.pinGlyph).toBe('#FFFFFF');
    expect(colors.dark.pinGlyph).toBe('#1B1300');
    expect(radius.md).toBe(18);
  });

  it('leaves none of the old teal under src', () => {
    const OLD = /#1F8A70|#34B892|#17735D|31,\s*138,\s*112/i;
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (OLD.test(readFileSync(path, 'utf8'))) offenders.push(path);
      }
    };
    walk(join(__dirname, '..', 'src'));
    expect(offenders).toEqual([]);
  });
});
