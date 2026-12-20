import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { colors } from '../src/theme/tokens';
import { decodePng } from './pngHelpers';

const ICONS = join(__dirname, '..', 'assets', 'icons');

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`;

describe('Night drive camera glyphs', () => {
  const files = ['alpr', 'speed', 'red_light'].flatMap((type) =>
    ['', '@2x', '@3x'].map((scale) => [`${type}${scale}.png`, `${type}-ink${scale}.png`]),
  );

  it.each(files)('%s has a dark-ink twin, %s, of the same shape', (white, ink) => {
    const w = decodePng(join(ICONS, white));
    const d = decodePng(join(ICONS, ink));
    expect([d.width, d.height]).toEqual([w.width, w.height]);
    let inked = 0;
    for (let i = 0; i < d.px.length; i += 4) {
      expect(d.px[i + 3]).toBe(w.px[i + 3]);
      if (d.px[i + 3]! > 0) {
        inked++;
        expect(hex(d.px[i]!, d.px[i + 1]!, d.px[i + 2]!)).toBe(colors.dark.pinGlyph);
      }
    }
    expect(inked).toBeGreaterThan(0);
  });
});
