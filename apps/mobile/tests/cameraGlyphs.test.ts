import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import { describe, expect, it } from '@jest/globals';

import { colors } from '../src/theme/tokens';

const ICONS = join(__dirname, '..', 'assets', 'icons');

/** Decodes an 8-bit RGBA, non-interlaced PNG (what scripts/render-icons.mjs writes). */
function decodePng(file: string) {
  const buf = readFileSync(file);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new Error(`${file}: not RGBA8`);
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]!;
      const a = x >= 4 ? px[y * stride + x - 4]! : 0;
      const b = y > 0 ? px[(y - 1) * stride + x]! : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4]! : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = (v + pred) & 0xff;
    }
  }
  return { width, height, px };
}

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
