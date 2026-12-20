/**
 * Text and icon sizes for the trip screen's guidance: the turn banner, the camera alert, the
 * speed readout and the trip bar. Settings → Accessibility → Extra-large guidance text makes them
 * much larger. Either way text also follows the phone's text size, capped so that the guidance
 * still leaves map to see: the cap is the largest point size a role may reach, tighter on a small
 * or short screen.
 */

export interface TextSize {
  fontSize: number;
  lineHeight: number;
  /** For `Text`: how far the system text size may grow it (never below 1). */
  maxFontSizeMultiplier: number;
}

export interface GuidanceSizes {
  large: boolean;
  banner: {
    distance: TextSize;
    title: TextSize;
    then: TextSize;
    /** The "Then" row; dropped on a short screen with extra-large text. */
    showThen: boolean;
    icon: number;
    thenIcon: number;
  };
  alert: {
    distance: TextSize;
    name: TextSize;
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
  };
  tripBar: {
    primary: TextSize;
    secondary: TextSize;
    caption: TextSize;
    /** The numbers wrap over the full width with End below them, instead of beside it. */
    stacked: boolean;
  };
}

/** Where the guidance is drawn, in points, and the phone's text size. */
export interface GuidanceRoom {
  /** The map pane the banner, alert and speed sign float over. */
  mapWidth: number;
  mapHeight: number;
  /** The trip bar's width: the map pane, or the side panel on wide screens. */
  barWidth: number;
  /** `useWindowDimensions().fontScale`. */
  fontScale: number;
}

/** [fontSize, lineHeight] normal and extra-large, and the largest point size on a small / roomy screen. */
interface Role {
  normal: [number, number];
  large: [number, number];
  cap: [number, number];
}

const ROLES = {
  bannerDistance: { normal: [34, 40], large: [50, 56], cap: [60, 80] },
  bannerTitle: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  bannerThen: { normal: [17, 24], large: [21, 26], cap: [24, 30] },
  alertDistance: { normal: [36, 42], large: [52, 58], cap: [60, 80] },
  alertName: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  // A small phone keeps the sign's old cap of 1.6x.
  signWord: { normal: [11, 12], large: [14, 16], cap: [17.6, 22] },
  signNumber: { normal: [30, 34], large: [42, 46], cap: [48, 60] },
  speedNumber: { normal: [26, 30], large: [38, 42], cap: [41.6, 56] },
  speedUnit: { normal: [14, 20], large: [17, 22], cap: [22.4, 28] },
  tripPrimary: { normal: [26, 32], large: [38, 44], cap: [44, 56] },
  tripSecondary: { normal: [20, 26], large: [28, 34], cap: [34, 44] },
  tripCaption: { normal: [14, 20], large: [17, 22], cap: [22, 28] },
} satisfies Record<string, Role>;

/** Below these the screen is small: narrower than a Pro Max, or shorter than a 4.7" phone. */
const ROOMY_WIDTH = 430;
const ROOMY_HEIGHT = 700;
/** A trip bar narrower than this can't hold three numbers and End in one row. */
const ROW_MIN_WIDTH = 340;
/** From this system text size the trip bar's numbers need the full width. */
const STACK_FONT_SCALE = 1.5;

const ROOMY: GuidanceRoom = { mapWidth: 1000, mapHeight: 1000, barWidth: 1000, fontScale: 1 };

export function guidanceSizes(large: boolean, room: GuidanceRoom = ROOMY): GuidanceSizes {
  const small = room.mapWidth < ROOMY_WIDTH || room.mapHeight < ROOMY_HEIGHT;
  const short = room.mapHeight < ROOMY_HEIGHT;
  const text = (role: Role): TextSize => {
    const [fontSize, lineHeight] = large ? role.large : role.normal;
    const cap = small ? role.cap[0] : role.cap[1];
    return { fontSize, lineHeight, maxFontSizeMultiplier: Math.max(1, cap / fontSize) };
  };
  const pick = (normal: number, big: number) => (large ? big : normal);
  return {
    large,
    banner: {
      distance: text(ROLES.bannerDistance),
      title: text(ROLES.bannerTitle),
      then: text(ROLES.bannerThen),
      showThen: !(large && short),
      icon: pick(56, 72),
      thenIcon: pick(24, 28),
    },
    alert: {
      distance: text(ROLES.alertDistance),
      name: text(ROLES.alertName),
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
    },
    tripBar: {
      primary: text(ROLES.tripPrimary),
      secondary: text(ROLES.tripSecondary),
      caption: text(ROLES.tripCaption),
      stacked: large || room.fontScale >= STACK_FONT_SCALE || room.barWidth < ROW_MIN_WIDTH,
    },
  };
}

/** The normal sizes, for components shown outside a trip screen. */
export const NORMAL_GUIDANCE: GuidanceSizes = guidanceSizes(false);
