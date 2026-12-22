import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { colors } from '../../../apps/mobile/src/theme/tokens';
import { frameAll } from '../src/cli';
import { frameScreenshot, layoutFrame, wrapCaption } from '../src/frame';
import { encodeRgbPng, readPngInfo } from '../src/png';
import { DISPLAY_SIZES, SHOTS, shotFileName } from '../src/shots';

/** A stand-in simulator screenshot: one flat color, at the iPhone 18 Pro Max size. */
const SAMPLE = { width: 1320, height: 2868, rgb: [255, 0, 200] as const };

function samplePng(width = SAMPLE.width, height = SAMPLE.height): Buffer {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb.set(SAMPLE.rgb, i);
  return encodeRgbPng(width, height, rgb);
}

/** Decodes the PNGs this tool writes (RGB, 8-bit, filter 0 on every row). */
function decodeRgb(png: Buffer): {
  width: number;
  height: number;
  at(x: number, y: number): number[];
} {
  const { width, height } = readPngInfo(png);
  const idat: Buffer[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 3 + 1;
  return {
    width,
    height,
    at: (x, y) => [...raw.subarray(y * stride + 1 + x * 3, y * stride + 1 + x * 3 + 3)],
  };
}

function hex(hexColor: string): number[] {
  const n = parseInt(hexColor.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

describe('frameScreenshot', () => {
  for (const [size, { width, height }] of Object.entries(DISPLAY_SIZES)) {
    it(`makes an exact ${width}×${height} RGB PNG with no alpha (${size}")`, () => {
      const png = frameScreenshot({
        screenshot: samplePng(),
        caption: 'Know where the cameras are',
        width,
        height,
      });
      const info = readPngInfo(png);
      expect(info).toEqual({ width, height, bitDepth: 8, colorType: 2 });
    });
  }

  it('puts the screenshot below the caption, on the app background, in the app font', () => {
    const { width, height } = DISPLAY_SIZES['6.9'];
    const caption = 'Know where the cameras are';
    const png = frameScreenshot({ screenshot: samplePng(), caption, width, height });
    const image = decodeRgb(png);
    const layout = layoutFrame(caption, width, height, SAMPLE.width, SAMPLE.height);
    const background = hex(colors.dark.background);

    // Corners of the canvas: the Night drive background.
    expect(image.at(0, 0)).toEqual(background);
    expect(image.at(width - 1, height - 1)).toEqual(background);
    // The middle of the screenshot: the screenshot itself.
    const { shot } = layout;
    expect(
      image.at(Math.round(shot.x + shot.width / 2), Math.round(shot.y + shot.height / 2)),
    ).toEqual([...SAMPLE.rgb]);
    // The rounded corner: background just inside the screenshot's bounding box.
    expect(image.at(shot.x + 2, shot.y + 2)).toEqual(background);
    // The screenshot keeps its shape and sits under the caption.
    expect(shot.width / shot.height).toBeCloseTo(SAMPLE.width / SAMPLE.height, 2);
    expect(shot.y).toBeGreaterThan(layout.captionY);
    expect(shot.y + shot.height).toBeLessThan(height);

    // The caption was drawn: some pixels of the caption band are the caption color.
    const text = hex(colors.dark.text);
    let drawn = 0;
    for (
      let y = layout.captionY - layout.fontSize;
      y < layout.captionY + layout.lineHeight;
      y += 2
    ) {
      for (let x = 0; x < width; x += 2) {
        if (image.at(x, y).every((v, i) => Math.abs(v - text[i]!) < 8)) drawn++;
      }
    }
    expect(drawn).toBeGreaterThan(500);
  });

  it('scales a screenshot of another size to fit', () => {
    const png = frameScreenshot({
      screenshot: samplePng(1206, 2622),
      caption: 'Clear turn-by-turn guidance',
      ...DISPLAY_SIZES['6.9'],
    });
    expect(readPngInfo(png)).toMatchObject({ ...DISPLAY_SIZES['6.9'], colorType: 2 });
  });

  it('keeps every caption to two lines', () => {
    for (const shot of SHOTS) {
      for (const caption of Object.values(shot.caption)) {
        for (const { width, height } of Object.values(DISPLAY_SIZES)) {
          expect(layoutFrame(caption, width, height, 1320, 2868).lines.length).toBeLessThanOrEqual(
            2,
          );
        }
      }
    }
  });

  it('frames a landscape iPhone Duo shot with the caption on one line', () => {
    for (const shot of SHOTS) {
      for (const caption of Object.values(shot.caption)) {
        const layout = layoutFrame(caption, 2853, 2007, 2853, 2007);
        expect(layout.lines).toHaveLength(1);
        expect(layout.shot.y).toBeGreaterThan(layout.captionY);
        expect(layout.shot.y + layout.shot.height).toBeLessThan(2007);
        expect(layout.shot.width).toBeGreaterThan(2853 * 0.65);
      }
    }
  });

  it('rejects a file that is not a PNG', () => {
    expect(() =>
      frameScreenshot({ screenshot: Buffer.from('nope'), caption: 'x', width: 10, height: 10 }),
    ).toThrow(TypeError);
  });
});

describe('wrapCaption', () => {
  it('wraps on words', () => {
    expect(wrapCaption('No account. No tracking.', 12)).toEqual(['No account.', 'No tracking.']);
    expect(wrapCaption('Supercalifragilistic word', 5)).toEqual(['Supercalifragilistic', 'word']);
  });

  it('balances two lines', () => {
    expect(wrapCaption('Know where the cameras are', 22)).toEqual([
      'Know where the',
      'cameras are',
    ]);
  });
});

describe('shot list', () => {
  it('matches the app screenshot scenes, in order', () => {
    const source = readFileSync(
      join(__dirname, '../../../apps/mobile/src/screenshot/scenes.ts'),
      'utf8',
    );
    const block = /SCREENSHOT_SCENES = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
    const scenes = [...block.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
    expect(SHOTS.map((s) => s.scene)).toEqual(scenes);
  });

  it('names no prices, police or tickets', () => {
    for (const shot of SHOTS) {
      for (const caption of Object.values(shot.caption)) {
        expect(caption).not.toMatch(/\$|free|police|polic|ticket|multa|radar|precio/i);
      }
    }
  });
});

describe('frameAll', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'store-screenshots-'));
    await mkdir(join(dir, 'raw', '6.3'), { recursive: true });
    await writeFile(join(dir, 'raw', '6.3', shotFileName(0, 'map')), samplePng(1206, 2622));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('frames what is there and lists what is missing', async () => {
    const run = await frameAll(join(dir, 'raw'), join(dir, 'framed'), 'es');
    expect(run.written).toEqual([join(dir, 'framed', '6.3', 'es', '01-map.png')]);
    expect(run.missing).toHaveLength(SHOTS.length * 4 - 1);
    const png = await readFile(run.written[0]!);
    expect(readPngInfo(png)).toMatchObject({ width: 1206, height: 2622, colorType: 2 });
  });
});
