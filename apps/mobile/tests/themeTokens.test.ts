import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';
import type { CameraType } from '@sightroute/core';

import { colors, radius, type ColorScheme, type ThemeColors } from '../src/theme/tokens';

/** WCAG 2 relative luminance of a #RRGGBB color. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2 contrast ratio, 1 to 21. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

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
 * on the alert red 3.9:1, so small text on an accent fill uses `accentStrong` instead. Known gap,
 * older than these looks: the speed readout's 14 pt unit caption sits on the alert red when
 * speeding.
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

  it.each(SCHEMES)(
    '%s: ink on each camera color is the more legible of light and dark',
    (scheme) => {
      const c = colors[scheme];
      for (const type of TYPES) {
        const ratio = contrast(c.onCamera[type], c.camera[type]);
        // Icons and the alert card's large text need 3:1.
        expect(ratio).toBeGreaterThanOrEqual(3);
        // White, or a near-black ink: whichever reads better on this color.
        const other = c.onCamera[type] === '#FFFFFF' ? '#111111' : '#FFFFFF';
        expect(ratio).toBeGreaterThanOrEqual(contrast(other, c.camera[type]));
      }
    },
  );

  it('uses the approved Daylight and Night drive values', () => {
    expect(colors.light.accent).toBe('#2F7BF6');
    expect(colors.dark.accent).toBe('#3BE3C3');
    expect(colors.light.route).toBe('#2F7BF6');
    expect(colors.dark.route).toBe('#3BE3C3');
    expect(colors.light.camera).toEqual({
      alpr: '#F2641F',
      speed: '#7C5CFF',
      red_light: '#D92D2D',
    });
    expect(colors.dark.camera).toEqual({ alpr: '#FFB020', speed: '#A78BFA', red_light: '#FF5C6C' });
    expect(colors.light.banner).toBe('#14213D');
    expect(colors.dark.pinRing).toBe('#1B2230');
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
