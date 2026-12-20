import { describe, expect, it } from '@jest/globals';

import {
  NORMAL_GUIDANCE,
  guidanceSizes,
  type GuidanceRoom,
  type TextSize,
} from '../src/nav/guidanceSizes';

/** iPhone SE / 13 mini class, the smallest phones the app supports. */
const SMALL_PHONE: GuidanceRoom = { mapWidth: 375, mapHeight: 667, barWidth: 375, fontScale: 1 };
/** A Pro Max class phone. */
const BIG_PHONE: GuidanceRoom = { mapWidth: 430, mapHeight: 932, barWidth: 430, fontScale: 1 };
/** An unfolded foldable or tablet: the bar sits in the 360 dp side panel. */
const SIDE: GuidanceRoom = { mapWidth: 640, mapHeight: 800, barWidth: 360, fontScale: 1 };

/** Every text role, flattened, with its name. */
function texts(sizes: ReturnType<typeof guidanceSizes>): [string, TextSize][] {
  const out: [string, TextSize][] = [];
  for (const [group, values] of Object.entries(sizes)) {
    if (typeof values !== 'object') continue;
    for (const [key, value] of Object.entries(values as object)) {
      if (value && typeof value === 'object' && 'fontSize' in value) {
        out.push([`${group}.${key}`, value as TextSize]);
      }
    }
  }
  return out;
}

/** The size text is drawn at under a system text size, after the cap. */
const drawn = (t: TextSize, fontScale: number) =>
  t.fontSize * Math.min(fontScale, t.maxFontSizeMultiplier);

describe('guidance sizes', () => {
  it('keeps the normal sizes as they were', () => {
    const n = NORMAL_GUIDANCE;
    expect(n.large).toBe(false);
    expect(n.banner.distance).toMatchObject({ fontSize: 34, lineHeight: 40 });
    expect(n.banner.title).toMatchObject({ fontSize: 20, lineHeight: 26 });
    expect(n.banner.icon).toBe(56);
    expect(n.alert.distance).toMatchObject({ fontSize: 36, lineHeight: 42 });
    expect(n.alert.name).toMatchObject({ fontSize: 20, lineHeight: 26 });
    expect(n.alert.icon).toBe(52);
    expect(n.speed.signNumber).toMatchObject({ fontSize: 30, lineHeight: 34 });
    expect(n.speed.number).toMatchObject({ fontSize: 26, lineHeight: 30 });
    expect(n.tripBar.primary).toMatchObject({ fontSize: 26, lineHeight: 32 });
    expect(n.tripBar.stacked).toBe(false);
  });

  it.each([SMALL_PHONE, BIG_PHONE, SIDE])(
    'extra-large makes every guidance text much bigger (%o)',
    (room) => {
      const normal = guidanceSizes(false, room);
      const large = guidanceSizes(true, room);
      const normalByName = new Map(texts(normal));
      for (const [name, t] of texts(large)) {
        const before = normalByName.get(name)!;
        expect({ name, ratio: t.fontSize / before.fontSize >= 1.2 }).toEqual({ name, ratio: true });
        expect(t.lineHeight).toBeGreaterThanOrEqual(t.fontSize);
      }
      expect(large.banner.distance.fontSize / normal.banner.distance.fontSize).toBeGreaterThan(1.4);
      expect(large.banner.icon).toBeGreaterThan(normal.banner.icon);
      expect(large.alert.icon).toBeGreaterThan(normal.alert.icon);
      expect(large.alert.minHeight).toBeGreaterThan(normal.alert.minHeight);
      expect(large.speed.signMinWidth).toBeGreaterThan(normal.speed.signMinWidth);
    },
  );

  it('still follows the system text size, up to a cap that fits the screen', () => {
    for (const large of [false, true]) {
      for (const room of [SMALL_PHONE, BIG_PHONE, SIDE]) {
        const sizes = guidanceSizes(large, room);
        for (const [name, t] of texts(sizes)) {
          // Never shrinks below its own size, and a bigger system text size never makes it
          // smaller.
          expect({ name, ok: t.maxFontSizeMultiplier >= 1 }).toEqual({ name, ok: true });
          expect(drawn(t, 1.5)).toBeGreaterThanOrEqual(drawn(t, 1));
        }
      }
    }
    // At the largest accessibility size the turn distance stops where a small phone still has map.
    const ax = guidanceSizes(true, { ...SMALL_PHONE, fontScale: 3.1 });
    expect(drawn(ax.banner.distance, 3.1)).toBeLessThanOrEqual(60);
    expect(drawn(ax.alert.distance, 3.1)).toBeLessThanOrEqual(60);
    expect(drawn(ax.tripBar.primary, 3.1)).toBeLessThanOrEqual(44);
    // A big screen allows more.
    const big = guidanceSizes(true, { ...BIG_PHONE, fontScale: 3.1 });
    expect(drawn(big.banner.distance, 3.1)).toBeGreaterThan(drawn(ax.banner.distance, 3.1));
  });

  it('caps the speed sign as before on a small phone', () => {
    const sizes = guidanceSizes(false, SMALL_PHONE);
    expect(drawn(sizes.speed.signNumber, 3)).toBeCloseTo(30 * 1.6, 5);
    expect(drawn(sizes.speed.number, 3)).toBeCloseTo(26 * 1.6, 5);
  });

  it('stacks the trip bar when the numbers would not fit beside the End button', () => {
    expect(guidanceSizes(false, SMALL_PHONE).tripBar.stacked).toBe(false);
    expect(guidanceSizes(true, SMALL_PHONE).tripBar.stacked).toBe(true);
    expect(guidanceSizes(true, SIDE).tripBar.stacked).toBe(true);
    expect(guidanceSizes(false, { ...SMALL_PHONE, fontScale: 1.6 }).tripBar.stacked).toBe(true);
    expect(guidanceSizes(false, { ...SIDE, barWidth: 300 }).tripBar.stacked).toBe(true);
  });

  it('drops the "Then" row on a short screen with extra-large text, to keep the map', () => {
    expect(guidanceSizes(true, SMALL_PHONE).banner.showThen).toBe(false);
    expect(guidanceSizes(true, BIG_PHONE).banner.showThen).toBe(true);
    expect(guidanceSizes(false, SMALL_PHONE).banner.showThen).toBe(true);
    // Landscape phone: short even though wide.
    expect(
      guidanceSizes(true, { mapWidth: 852, mapHeight: 393, barWidth: 852, fontScale: 1 }).banner
        .showThen,
    ).toBe(false);
  });
});
