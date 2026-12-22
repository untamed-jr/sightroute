import { describe, expect, it } from '@jest/globals';

import { mapStrings } from '../src/i18n/map';
import { mapEs } from '../src/i18n/es/map';
import {
  CREDIT_CHARS,
  MIN_MAP,
  NORMAL_GUIDANCE,
  creditsHeight,
  drawnSize,
  guidanceHeights,
  guidanceSizes,
  type GuidanceRoom,
  type TextSize,
} from '../src/nav/guidanceSizes';

/** iPhone SE class: the smallest phones the app supports. */
const SMALL_PHONE: GuidanceRoom = {
  mapWidth: 375,
  mapHeight: 667,
  barWidth: 375,
  fontScale: 1,
  topInset: 20,
};
/** iPhone 15 class. */
const PHONE: GuidanceRoom = {
  mapWidth: 393,
  mapHeight: 852,
  barWidth: 393,
  fontScale: 1,
  topInset: 59,
};
/** A Pro Max class phone. */
const BIG_PHONE: GuidanceRoom = { mapWidth: 430, mapHeight: 932, barWidth: 430, fontScale: 1 };
/** An unfolded foldable or tablet: the bar sits in the 360 dp side panel. */
const SIDE: GuidanceRoom = {
  mapWidth: 640,
  mapHeight: 800,
  barWidth: 360,
  fontScale: 1,
  topInset: 24,
  barCovers: false,
};
/** A foldable half open on a table: the map above the fold, the bar below it. */
const TABLETOP: GuidanceRoom = {
  mapWidth: 840,
  mapHeight: 420,
  barWidth: 840,
  fontScale: 1,
  barCovers: false,
};
/** One screen of a Surface Duo, with the turn list on the other. */
const SPLIT: GuidanceRoom = {
  mapWidth: 540,
  mapHeight: 720,
  barWidth: 540,
  fontScale: 1,
  topInset: 24,
  barCovers: false,
};
/** A phone in landscape wide enough for the side panel (iPhone 15: 852 wide). */
const LANDSCAPE: GuidanceRoom = {
  mapWidth: 492,
  mapHeight: 393,
  barWidth: 360,
  fontScale: 1,
  barCovers: false,
};
const ROOMS = { SMALL_PHONE, PHONE, BIG_PHONE, SIDE, TABLETOP, SPLIT, LANDSCAPE };

/** Every text role, flattened, with its name. */
function texts(sizes: ReturnType<typeof guidanceSizes>): [string, TextSize][] {
  const out: [string, TextSize][] = [];
  for (const [group, values] of Object.entries(sizes)) {
    if (typeof values !== 'object' || Array.isArray(values)) continue;
    for (const [key, value] of Object.entries(values as object)) {
      if (value && typeof value === 'object' && 'fontSize' in value) {
        out.push([`${group}.${key}`, value as TextSize]);
      }
    }
  }
  return out;
}

const drawn = (t: TextSize, fontScale: number) => drawnSize(t, fontScale, 'fontSize');

describe('guidance sizes', () => {
  it('keeps the normal sizes and scaling as they were in 0.3.0', () => {
    const n = NORMAL_GUIDANCE;
    expect(n.large).toBe(false);
    expect(n.trims).toEqual([]);
    expect(n.banner.distance).toEqual({ fontSize: 34, lineHeight: 40, maxFontSizeMultiplier: 0 });
    expect(n.banner.title).toEqual({ fontSize: 20, lineHeight: 26, maxFontSizeMultiplier: 0 });
    expect(n.banner.icon).toBe(56);
    expect(n.alert.distance).toEqual({ fontSize: 36, lineHeight: 42, maxFontSizeMultiplier: 0 });
    expect(n.alert.icon).toBe(52);
    expect(n.tripBar.primary).toEqual({ fontSize: 26, lineHeight: 32, maxFontSizeMultiplier: 0 });
    expect(n.tripBar.stacked).toBe(false);
    // The speed sign alone has kept its 1.6x cap.
    expect(n.speed.signNumber).toEqual({
      fontSize: 30,
      lineHeight: 34,
      maxFontSizeMultiplier: 1.6,
    });
    expect(n.speed.number.maxFontSizeMultiplier).toBe(1.6);
    // A small phone at the default text size gives nothing up.
    expect(guidanceSizes(false, SMALL_PHONE).trims).toEqual([]);
  });

  it.each(Object.entries(ROOMS))('%s: extra-large makes every guidance text bigger', (_, room) => {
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
    expect(large.speed.signMinWidth).toBeGreaterThan(normal.speed.signMinWidth);
  });

  it('never draws smaller with the setting on, at any system text size', () => {
    for (const room of Object.values(ROOMS)) {
      for (const fontScale of [0.85, 1, 1.35, 2, 3.1]) {
        const r = { ...room, fontScale };
        const normal = new Map(texts(guidanceSizes(false, r)));
        for (const [name, t] of texts(guidanceSizes(true, r))) {
          const ok = drawn(t, fontScale) >= drawn(normal.get(name)!, fontScale) - 1e-9;
          expect({ name, fontScale, ok }).toEqual({ name, fontScale, ok: true });
        }
      }
    }
  });

  it('is clearly bigger at the default and a larger system text size, on a small phone too', () => {
    for (const fontScale of [1, 1.35]) {
      const r = { ...SMALL_PHONE, fontScale };
      const normal = new Map(texts(guidanceSizes(false, r)));
      for (const [name, t] of texts(guidanceSizes(true, r))) {
        const ratio = drawn(t, fontScale) / drawn(normal.get(name)!, fontScale);
        expect({ name, fontScale, ok: ratio >= 1.15 }).toEqual({ name, fontScale, ok: true });
      }
    }
  });

  it('grows extra-large text with the system size only up to what the map pane has room for', () => {
    const at = (room: GuidanceRoom, fontScale: number) =>
      drawn(guidanceSizes(true, { ...room, fontScale }).banner.distance, fontScale);
    expect(at(SMALL_PHONE, 1)).toBe(50);
    expect(at(SMALL_PHONE, 1.15)).toBeCloseTo(57.5, 5);
    expect(at(SMALL_PHONE, 1.35)).toBe(60);
    expect(at(BIG_PHONE, 1.35)).toBeCloseTo(67.5, 5);
    // Past the cap, as big as normal mode draws it, never smaller.
    expect(at(SMALL_PHONE, 3.1)).toBeCloseTo(34 * 3.1, 5);
  });

  it('stacks the trip bar when the numbers would not fit beside the End button', () => {
    expect(guidanceSizes(false, SMALL_PHONE).tripBar.stacked).toBe(false);
    expect(guidanceSizes(true, SMALL_PHONE).tripBar.stacked).toBe(true);
    expect(guidanceSizes(true, SIDE).tripBar.stacked).toBe(true);
    expect(guidanceSizes(false, { ...SMALL_PHONE, fontScale: 1.6 }).tripBar.stacked).toBe(true);
    expect(guidanceSizes(false, { ...SIDE, barWidth: 300 }).tripBar.stacked).toBe(true);
  });

  it('gives up the least it can, in order, to leave map to see', () => {
    // A big phone has room for everything.
    expect(guidanceSizes(true, BIG_PHONE).trims).toEqual([]);
    expect(guidanceSizes(true, BIG_PHONE).banner.showThen).toBe(true);
    // A small phone first drops "Then", then second lines, then the sign while an alert shows.
    const small = guidanceSizes(true, SMALL_PHONE);
    expect(small.trims).toEqual(['then', 'oneLine', 'signDuringAlert']);
    expect(small.banner).toMatchObject({ showThen: false, titleLines: 1 });
    expect(small.alert.nameLines).toBe(1);
    expect(small.speed.hideWithAlert).toBe(true);
    expect(small.tripBar.maxStats).toBe(3);
    // A larger system text size on top also drops distance left from the trip bar.
    expect(guidanceSizes(true, { ...SMALL_PHONE, fontScale: 1.35 }).tripBar.maxStats).toBe(2);
  });

  it.each(Object.entries(ROOMS))(
    '%s: leaves map to see, with an alert up, at the default and 1.35x text sizes',
    (_, room) => {
      for (const large of [false, true]) {
        for (const fontScale of [1, 1.35]) {
          const r = { ...room, fontScale };
          const free = guidanceHeights(guidanceSizes(large, r), r);
          // The smallest phone at 1.35x with extra-large text keeps a little less than the target.
          const need = large && fontScale > 1 && room === SMALL_PHONE ? 60 : MIN_MAP;
          expect({ large, fontScale, ok: free.freeWithAlert >= need }).toEqual({
            large,
            fontScale,
            ok: true,
          });
          // Large text on a small pane, with the sign up, leaves a thinner strip between the
          // turn banner and the sign, but they never meet.
          expect(free.freeWithoutAlert).toBeGreaterThanOrEqual(fontScale > 1 ? 20 : need);
        }
      }
    },
  );

  const CREDITS = { backupRouting: false, maxScale: 1.6 };

  it('counts the credits at the height they really take', () => {
    // Two lines for the map data and one for Geoapify on the 6.3-inch screenshots, not 40 pt.
    expect(creditsHeight(CREDITS, { ...PHONE, mapWidth: 402 })).toBe(32 + 6 + 18);
    // One row where the map pane is wide enough.
    expect(creditsHeight(CREDITS, SIDE)).toBe(18);
    // They follow the phone's text size, up to 1.6x.
    const at = (fontScale: number) => creditsHeight(CREDITS, { ...PHONE, fontScale });
    expect(at(1.35)).toBeGreaterThan(at(1));
    expect(at(3.1)).toBe(at(1.6));
  });

  it('knows how long the credits are, in both languages', () => {
    for (const s of [mapStrings, mapEs]) {
      expect(s.attribution).toHaveLength(CREDIT_CHARS.map);
      expect(s.poweredBy).toHaveLength(CREDIT_CHARS.geoapify);
      expect(s.openrouteservice).toHaveLength(CREDIT_CHARS.openrouteservice);
    }
  });

  it('adds the openrouteservice credit only where nothing is given up for it', () => {
    const shown = (large: boolean, room: GuidanceRoom) =>
      guidanceSizes(large, room).credits.backupRouting;
    expect(shown(false, SMALL_PHONE)).toBe(false);
    expect(shown(true, SMALL_PHONE)).toBe(false);
    expect(shown(false, PHONE)).toBe(true);
    expect(shown(true, BIG_PHONE)).toBe(true);
    expect(shown(false, SIDE)).toBe(true);
    for (const room of Object.values(ROOMS)) {
      for (const large of [false, true]) {
        const sizes = guidanceSizes(large, room);
        if (!sizes.credits.backupRouting) continue;
        expect(guidanceHeights(sizes, room).freeWithAlert).toBeGreaterThanOrEqual(MIN_MAP);
      }
    }
  });

  it('never lets an alert card reach the credits at the default and 1.35x text sizes', () => {
    for (const room of Object.values(ROOMS)) {
      for (const large of [false, true]) {
        for (const fontScale of [1, 1.35]) {
          const r = { ...room, fontScale };
          const sizes = guidanceSizes(large, r);
          const { freeWithAlert, credits } = guidanceHeights(sizes, r);
          // With the sign up, the credits under it are already taken off the free map.
          const clear = sizes.speed.hideWithAlert ? freeWithAlert - credits : freeWithAlert;
          expect(clear).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
