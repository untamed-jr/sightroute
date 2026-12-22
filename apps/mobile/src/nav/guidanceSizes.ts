/**
 * Text and icon sizes for the trip screen's guidance: the turn banner, the camera alert, the
 * speed readout and the trip bar. Settings → Accessibility → Extra-large guidance text makes them
 * much larger.
 *
 * Text follows the phone's text size in both modes:
 * - normal: as in 0.3.0, with no cap, except the speed sign, which stops at 1.6x so it never
 *   covers too much of the map;
 * - extra-large: the larger base size grows with the text size up to a cap that fits the map
 *   pane (tighter on a small or short pane), and never draws smaller than normal mode would.
 */

export interface TextSize {
  fontSize: number;
  lineHeight: number;
  /** For `Text`: how far the system text size may grow it. 0 means no limit. */
  maxFontSizeMultiplier: number;
}

export interface GuidanceSizes {
  large: boolean;
  banner: {
    distance: TextSize;
    title: TextSize;
    titleLines: number;
    then: TextSize;
    /** The "Then" row; dropped on a short pane with extra-large text. */
    showThen: boolean;
    icon: number;
    thenIcon: number;
  };
  alert: {
    distance: TextSize;
    name: TextSize;
    nameLines: number;
    icon: number;
    /** The icon inside a shape-coded outline. */
    shapedIcon: number;
    minHeight: number;
  };
  speed: {
    signWord: TextSize;
    signNumber: TextSize;
    signMinWidth: number;
    number: TextSize;
    unit: TextSize;
    boxMin: number;
    /** While a camera alert shows, hide the sign: on a short pane there is no room for both. */
    hideWithAlert: boolean;
  };
  tripBar: {
    primary: TextSize;
    secondary: TextSize;
    caption: TextSize;
    /** The numbers wrap over the full width with End below them, instead of beside it. */
    stacked: boolean;
    /** How many numbers to show (arrival, time left, distance left), most important first. */
    maxStats: number;
  };
  credits: {
    /** There is room for the openrouteservice credit too, without giving up anything else. */
    backupRouting: boolean;
    /** How far the phone's text size may grow them. */
    maxScale: number;
  };
  /** Trims made so the guidance leaves `MIN_MAP` of map, in the order they were made. */
  trims: GuidanceTrim[];
}

/**
 * What is given up, in this order, when the guidance would cover the map pane: the banner's
 * "Then" row; the street and camera name's second line; the speed sign while an alert shows;
 * the trip bar's distance left.
 */
export type GuidanceTrim = 'then' | 'oneLine' | 'signDuringAlert' | 'distanceLeft';
const TRIMS: GuidanceTrim[] = ['then', 'oneLine', 'signDuringAlert', 'distanceLeft'];

/** The least map, in points, the guidance should leave uncovered even while an alert shows. */
export const MIN_MAP = 80;

/** Where the guidance is drawn, in points, and the phone's text size. */
export interface GuidanceRoom {
  /** The map pane the banner, alert and speed sign float over. */
  mapWidth: number;
  mapHeight: number;
  /** The trip bar's width: the map pane, or the side panel on wide screens. */
  barWidth: number;
  /** `useWindowDimensions().fontScale`. */
  fontScale: number;
  /** Space above the banner (the safe-area top, when the map reaches the top of the window). */
  topInset?: number;
  /** The trip bar covers the bottom of the map pane (false when it is in a side panel). */
  barCovers?: boolean;
  /** Width the map credits can't use: their margins and the buttons beside them. */
  creditsInset?: number;
}

/**
 * [fontSize, lineHeight] in normal and extra-large, the extra-large cap in points on a small /
 * roomy pane, and normal mode's own cap as a multiplier (0: none).
 */
interface Role {
  normal: [number, number];
  large: [number, number];
  cap: [number, number];
  normalCap?: number;
}

/** The speed sign's cap since 0.3.0. */
const SIGN_SCALE = 1.6;

const ROLES = {
  bannerDistance: { normal: [34, 40], large: [50, 56], cap: [60, 80] },
  bannerTitle: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  bannerThen: { normal: [17, 24], large: [21, 26], cap: [28, 32] },
  alertDistance: { normal: [36, 42], large: [52, 58], cap: [60, 80] },
  alertName: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  signWord: { normal: [11, 12], large: [14, 16], cap: [17.6, 22], normalCap: SIGN_SCALE },
  signNumber: { normal: [30, 34], large: [42, 46], cap: [48, 60], normalCap: SIGN_SCALE },
  speedNumber: { normal: [26, 30], large: [38, 42], cap: [41.6, 56], normalCap: SIGN_SCALE },
  speedUnit: { normal: [14, 20], large: [17, 22], cap: [22.4, 28], normalCap: SIGN_SCALE },
  tripPrimary: { normal: [26, 32], large: [38, 44], cap: [44, 56] },
  tripSecondary: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  tripCaption: { normal: [14, 20], large: [17, 22], cap: [22, 28] },
} satisfies Record<string, Role>;

/** Below these the pane is small: narrower than a Pro Max, or shorter than a 4.7" phone. */
const ROOMY_WIDTH = 430;
const ROOMY_HEIGHT = 700;
/** A trip bar narrower than this can't hold three numbers and End in one row. */
const ROW_MIN_WIDTH = 340;
/** From this system text size the trip bar's numbers need the full width. */
const STACK_FONT_SCALE = 1.5;

const ROOMY: GuidanceRoom = { mapWidth: 1000, mapHeight: 1000, barWidth: 1000, fontScale: 1 };

/** The size a role is drawn at for a system text size (RN multiplies, then applies the cap). */
export function drawnSize(t: TextSize, fontScale: number, which: 'fontSize' | 'lineHeight') {
  const cap = t.maxFontSizeMultiplier > 0 ? t.maxFontSizeMultiplier : Infinity;
  return t[which] * Math.min(fontScale, cap);
}

export function guidanceSizes(large: boolean, room: GuidanceRoom = ROOMY): GuidanceSizes {
  const untrimmed = sizesFor(large, room, []);
  const trims: GuidanceTrim[] = [];
  let sizes = untrimmed;
  for (const trim of TRIMS) {
    if (hasRoom(sizes, room)) break;
    trims.push(trim);
    sizes = sizesFor(large, room, trims);
  }
  // Nothing left to give up: the credits stay at their own size, so an alert card misses them.
  if (!hasRoom(sizes, room)) sizes = { ...sizes, credits: { backupRouting: false, maxScale: 1 } };
  // The openrouteservice credit only where it takes nothing from the map or the guidance.
  const withBackup = { ...sizes, credits: { ...sizes.credits, backupRouting: true } };
  return !sizes.speed.hideWithAlert && hasRoom(withBackup, room) ? withBackup : sizes;
}

/** Enough map is left while an alert shows, and the alert card stays clear of the credits. */
function hasRoom(sizes: GuidanceSizes, room: GuidanceRoom): boolean {
  const { freeWithAlert, credits } = guidanceHeights(sizes, room);
  return freeWithAlert >= (sizes.speed.hideWithAlert ? Math.max(MIN_MAP, credits) : MIN_MAP);
}

function sizesFor(large: boolean, room: GuidanceRoom, trims: GuidanceTrim[]): GuidanceSizes {
  const small = room.mapWidth < ROOMY_WIDTH || room.mapHeight < ROOMY_HEIGHT;
  const s = room.fontScale;
  const text = (role: Role): TextSize => {
    if (!large) {
      const [fontSize, lineHeight] = role.normal;
      return { fontSize, lineHeight, maxFontSizeMultiplier: role.normalCap ?? 0 };
    }
    const [fontSize, lineHeight] = role.large;
    const cap = small ? role.cap[0] : role.cap[1];
    // Grows up to the cap, and past it only as far as normal mode draws at this text size, so
    // turning the setting on never makes text smaller.
    const normal = role.normal[0] * (role.normalCap ? Math.min(s, role.normalCap) : s);
    return {
      fontSize,
      lineHeight,
      maxFontSizeMultiplier: Math.max(1, Math.max(normal, cap) / fontSize),
    };
  };
  const pick = (normal: number, big: number) => (large ? big : normal);
  const oneLine = trims.includes('oneLine');
  return {
    large,
    banner: {
      distance: text(ROLES.bannerDistance),
      title: text(ROLES.bannerTitle),
      titleLines: oneLine ? 1 : 2,
      then: text(ROLES.bannerThen),
      showThen: !trims.includes('then'),
      icon: pick(56, 72),
      thenIcon: pick(24, 28),
    },
    alert: {
      distance: text(ROLES.alertDistance),
      name: text(ROLES.alertName),
      nameLines: oneLine ? 1 : 2,
      icon: pick(52, 64),
      shapedIcon: pick(30, 38),
      minHeight: pick(88, 108),
    },
    speed: {
      signWord: text(ROLES.signWord),
      signNumber: text(ROLES.signNumber),
      signMinWidth: pick(58, 76),
      number: text(ROLES.speedNumber),
      unit: text(ROLES.speedUnit),
      boxMin: pick(58, 76),
      hideWithAlert: trims.includes('signDuringAlert'),
    },
    tripBar: {
      primary: text(ROLES.tripPrimary),
      secondary: text(ROLES.tripSecondary),
      caption: text(ROLES.tripCaption),
      stacked: large || s >= STACK_FONT_SCALE || room.barWidth < ROW_MIN_WIDTH,
      maxStats: trims.includes('distanceLeft') ? 2 : 3,
    },
    credits: { backupRouting: false, maxScale: CREDITS_MAX_SCALE },
    trims: [...trims],
  };
}

/** Spacing the trip screen puts around the guidance, in points (see app/navigate.tsx). */
const PAD = 16;
const GAP = 8;
const END_BUTTON = 52;
/** Left margin 8, right margin 16, the 56 pt buttons and 8 between them and the credits. */
const CREDITS_INSET = 88;
/** The trip map's credits grow with the phone's text size only this far, like the speed sign. */
const CREDITS_MAX_SCALE = SIGN_SCALE;
/** Text size, line height, padding and gap of the credits (`map/overlays.tsx`). */
const CREDIT = { size: 11, lineHeight: 14, padX: 6, padY: 2, gap: 6 };
/**
 * Lengths, in characters, of the map, Geoapify and openrouteservice credits. They are the same in
 * both languages; a test checks them against the strings.
 */
export const CREDIT_CHARS = { map: 59, geoapify: 19, openrouteservice: 54 };
/** Average advance of the credits' text as a share of its size: measured 0.51, rounded up. */
const CREDIT_CHAR_WIDTH = 0.52;
/** Widest typical values in the trip bar, in characters: "12:45 PM", "1 h 20 min", "12.5 mi". */
const STAT_CHARS = [8, 10, 7];
/** Inter's average advance at these weights, as a share of the font size. */
const CHAR_WIDTH = 0.6;

export interface GuidanceHeights {
  /** The turn banner, at its tallest (title on all its lines). */
  banner: number;
  /** The camera alert card, at its tallest. */
  alert: number;
  /** The map credits, with the space under them. */
  credits: number;
  /** The speed sign, with the space between it and the credits. */
  sign: number;
  /** The trip bar, when it covers the bottom of the map pane (the overlay arrangement). */
  bar: number;
  /**
   * Map left uncovered while an alert shows, and with none. With the sign hidden, the strip the
   * credits lie in counts as map: they are see-through labels at its edge.
   */
  freeWithAlert: number;
  freeWithoutAlert: number;
}

/** The map credits' height: each is a box that wraps its text, and the boxes wrap in rows. */
export function creditsHeight(
  { backupRouting, maxScale }: GuidanceSizes['credits'],
  room: GuidanceRoom,
): number {
  const scale = Math.min(room.fontScale, maxScale);
  const available = Math.max(1, room.mapWidth - (room.creditsInset ?? CREDITS_INSET));
  const { map, geoapify, openrouteservice } = CREDIT_CHARS;
  const boxes = [map, geoapify, ...(backupRouting ? [openrouteservice] : [])].map((chars) => {
    const text = chars * CREDIT_CHAR_WIDTH * CREDIT.size * scale;
    const inner = Math.max(1, available - CREDIT.padX * 2);
    // Words don't fill a wrapped line exactly.
    const lines = text <= inner ? 1 : Math.ceil(text / (inner * 0.9));
    return {
      width: Math.min(text + CREDIT.padX * 2, available),
      height: lines * CREDIT.lineHeight * scale + CREDIT.padY * 2,
    };
  });
  let total = 0;
  let rowWidth = 0;
  let rowHeight = 0;
  for (const box of boxes) {
    if (rowWidth > 0 && rowWidth + CREDIT.gap + box.width > available) {
      total += rowHeight + CREDIT.gap;
      rowWidth = box.width;
      rowHeight = box.height;
    } else {
      rowWidth += (rowWidth > 0 ? CREDIT.gap : 0) + box.width;
      rowHeight = Math.max(rowHeight, box.height);
    }
  }
  return total + rowHeight;
}

/**
 * A worst-case estimate of how much of the map pane the guidance covers: every text on all the
 * lines it may take, and the trip bar wrapping as its typical widest values would.
 */
export function guidanceHeights(sizes: GuidanceSizes, room: GuidanceRoom): GuidanceHeights {
  const { barCovers = true, topInset = 0 } = room;
  const lh = (t: TextSize) => drawnSize(t, room.fontScale, 'lineHeight');
  const fs = (t: TextSize) => drawnSize(t, room.fontScale, 'fontSize');
  const b = sizes.banner;
  const thenRow = b.showThen ? lh(b.then) + PAD : 0;
  const banner = PAD * 2 + Math.max(b.icon, lh(b.distance) + lh(b.title) * b.titleLines) + thenRow;
  const a = sizes.alert;
  const alert = Math.max(a.minHeight, PAD * 2 + lh(a.distance) + lh(a.name) * a.nameLines);
  const sp = sizes.speed;
  const signBox = 4 + 2 + 5 + lh(sp.signWord) * 2 + lh(sp.signNumber);
  const sign = Math.max(signBox, sp.boxMin, lh(sp.number) + lh(sp.unit)) + GAP;
  const credits = creditsHeight(sizes.credits, room) + GAP;

  let bar = 0;
  if (barCovers) {
    const t = sizes.tripBar;
    const statHeight = Math.max(lh(t.primary), lh(t.secondary)) + lh(t.caption);
    const widths = STAT_CHARS.slice(0, t.maxStats).map(
      (chars, i) => chars * CHAR_WIDTH * fs(i === 0 ? t.primary : t.secondary),
    );
    const inner = room.barWidth - PAD * 2;
    let rows = 1;
    let used = 0;
    for (const w of widths) {
      if (used > 0 && used + PAD + w > inner) {
        rows++;
        used = w;
      } else used += (used > 0 ? PAD : 0) + w;
    }
    bar = t.stacked
      ? PAD * 2 + rows * statHeight + (rows - 1) * PAD + PAD + END_BUTTON
      : PAD * 2 + Math.max(statHeight, END_BUTTON);
  }
  const top = topInset + GAP + banner + GAP;
  const freeWithoutAlert = room.mapHeight - top - bar - sign - credits;
  const freeWithAlert =
    room.mapHeight - top - alert - GAP - bar - (sizes.speed.hideWithAlert ? 0 : sign + credits);
  return { banner, alert, credits, sign, bar, freeWithAlert, freeWithoutAlert };
}

/** The normal sizes, for components shown outside a trip screen. */
export const NORMAL_GUIDANCE: GuidanceSizes = guidanceSizes(false);
