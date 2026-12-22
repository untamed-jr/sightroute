import type { CarPlayInsets, CarPlayLayout } from '../../modules/carplay';
import type { GuidanceSizes, TextSize } from '../nav/guidanceSizes';

/** CarPlay's column of map buttons, for the moment before it says where they are. */
const MAP_BUTTON_COLUMN = 56;
const NONE: CarPlayInsets = { top: 0, left: 0, bottom: 0, right: 0 };

/**
 * Insets of the part of the map that no panel, bar or map button covers: the safe area, less the
 * column of map buttons at the side CarPlay's guide says they are.
 */
export function clearArea(layout: CarPlayLayout | null): CarPlayInsets {
  const safe = layout?.safeArea ?? NONE;
  const left = Math.max(safe.left, layout?.clearArea?.left ?? 0);
  const right = Math.max(safe.right, layout?.clearArea?.right ?? 0);
  // Only the sides are taken from the guide. If it leaves the buttons out by some other edge, keep
  // clear of a column at the right, where CarPlay puts them.
  const sided = left > safe.left || right > safe.right;
  return { ...safe, left, right: sided ? right : safe.right + MAP_BUTTON_COLUMN };
}

/** Space between the map's edge, the credit and the speed limit sign. */
export const CAR_MAP_MARGIN = 6;
/** Roughly the credit's width per character, for how many lines it takes. */
const CREDIT_CHAR_WIDTH = 5;
/** Half the marker and its halo, with some air. */
const PUCK_CLEARANCE = 28;
const GAP = 8;

/** The phone's text size setting is for the phone: the car's display is at arm's length. */
function text(fontSize: number, lineHeight: number): TextSize {
  return { fontSize, lineHeight, maxFontSizeMultiplier: 1 };
}

export const CAR_CREDIT = text(9, 12);

const REGULAR: GuidanceSizes['speed'] = {
  signWord: text(11, 12),
  signNumber: text(30, 34),
  signMinWidth: 60,
  number: text(26, 30),
  unit: text(14, 18),
  boxMin: 60,
  hideWithAlert: false,
};
const COMPACT: GuidanceSizes['speed'] = {
  signWord: text(9, 10),
  signNumber: text(24, 27),
  signMinWidth: 48,
  number: text(20, 23),
  unit: text(11, 14),
  boxMin: 42,
  hideWithAlert: false,
};

/** Border and padding of the sign around its text (`SpeedLimitSign`). */
const SIGN_FRAME = 11;

export interface CarSpeedSign {
  sizes: GuidanceSizes['speed'];
  arrangement: 'row' | 'column' | 'limit-only';
  width: number;
  height: number;
}

/**
 * How the speed limit sign and the current speed fit in the bottom left of the clear part of the
 * map, above the credit, without reaching the car marker in the middle: the phone's size where
 * there is room, else smaller, one under the other, or the limit alone. Null when not even that
 * fits.
 */
export function carSpeedSign(layout: CarPlayLayout | null, credit: string): CarSpeedSign | null {
  if (!layout) return null;
  const { size, safeArea } = layout;
  const clear = clearArea(layout);
  const width = size.width - clear.left - clear.right - 2 * CAR_MAP_MARGIN;
  const creditLines = Math.ceil((credit.length * CREDIT_CHAR_WIDTH) / Math.max(1, width));
  const height =
    size.height -
    clear.top -
    clear.bottom -
    creditLines * CAR_CREDIT.lineHeight -
    2 * CAR_MAP_MARGIN;
  // The marker sits in the middle of the safe area (the follow camera's padding).
  const puckLeft = (safeArea.left + size.width - safeArea.right) / 2 - PUCK_CLEARANCE;
  const puckBottom = (safeArea.top + size.height - safeArea.bottom) / 2 + PUCK_CLEARANCE;
  const beside = puckLeft - clear.left - CAR_MAP_MARGIN;
  const below =
    size.height -
    clear.bottom -
    creditLines * CAR_CREDIT.lineHeight -
    2 * CAR_MAP_MARGIN -
    puckBottom;

  for (const arrangement of ['row', 'column', 'limit-only'] as const) {
    for (const sizes of [REGULAR, COMPACT]) {
      const signHeight = 2 * sizes.signWord.lineHeight + sizes.signNumber.lineHeight + SIGN_FRAME;
      const speedHeight = Math.max(sizes.boxMin, sizes.number.lineHeight + sizes.unit.lineHeight);
      const w =
        arrangement === 'row' ? sizes.signMinWidth + GAP + sizes.boxMin : sizes.signMinWidth;
      const h = arrangement === 'column' ? signHeight + GAP + speedHeight : signHeight;
      if (w <= width && h <= height && (w <= beside || h <= below)) {
        return { sizes, arrangement, width: w, height: h };
      }
    }
  }
  return null;
}
