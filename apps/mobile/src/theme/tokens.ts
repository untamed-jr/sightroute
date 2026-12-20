import type { CameraType } from '@sightroute/core';

export type ColorScheme = 'light' | 'dark';

/**
 * Fixed colors used outside the theme: the Android trip notification and
 * the alert red. The Daylight blue is the brand accent; Night drive's teal is `colors.dark.accent`.
 */
export const palette = {
  accent: '#2F7BF6',
  alert: '#E5484D',
  white: '#FFFFFF',
} as const;

/**
 * Pin and chip color for each camera type, per look. Within a look the three differ in
 * lightness, not only hue: plate readers orange (amber at night), speed violet, red-light red.
 */
export const cameraColors: Record<ColorScheme, Record<CameraType, string>> = {
  light: { alpr: '#F2641F', speed: '#6D4AFF', red_light: '#D92D2D' },
  dark: { alpr: '#FFB020', speed: '#A78BFA', red_light: '#FF5C6C' },
};

/** Near-black ink for text and icons on the light camera colors. */
const CAMERA_INK_LIGHT = '#1C1C1E';
/** Navy ink for text and icons on Night drive's bright camera colors. */
const CAMERA_INK_DARK = '#0E1520';

export interface ThemeColors {
  /** Screen background. */
  background: string;
  /** Cards, rows, floating buttons. */
  surface: string;
  /** Pressed state and raised elements on top of `surface`. */
  surfaceRaised: string;
  border: string;
  text: string;
  textSecondary: string;
  /** The one accent, for fills (buttons, switches). */
  accent: string;
  /** Accent used as text or icon on `background` (tuned for WCAG AA contrast). */
  accentText: string;
  /**
   * Accent fill for small (body-size) text in `onAccent`, such as a selected chip. `accent` itself
   * only carries large text (19 pt bold labels) and icons.
   */
  accentStrong: string;
  /** Text and icons on an `accent` or `accentStrong` fill. */
  onAccent: string;
  alert: string;
  /** Alert color used as text on `background`/`surface` (tuned for WCAG AA contrast). */
  alertText: string;
  /**
   * Alert fill for small text in `onAlert`, such as the speed readout's unit when speeding.
   * `alert` itself only carries large text and icons.
   */
  alertStrong: string;
  /** Text and icons on an `alert` or `alertStrong` fill. */
  onAlert: string;
  /** Scrim behind sheets. */
  overlay: string;
  /** The selected route line. */
  route: string;
  /** The border drawn under the route line. */
  routeCasing: string;
  /** Alternate routes, drawn muted under the selected one. */
  routeAlternate: string;
  /** The turn banner during a trip. */
  banner: string;
  bannerText: string;
  bannerSubtext: string;
  /** The ring around camera pins on the map. Red-light pins always get a white ring. */
  pinRing: string;
  /**
   * The camera glyph drawn on map pins. It is a PNG, so it only comes in white and in this
   * Night drive ink (`node scripts/render-icons.mjs --glyphs` makes the ink PNGs).
   */
  pinGlyph: string;
  /**
   * The ring around a shape-coded camera badge in lists, sheets and route cards, so its outline
   * reaches 3:1 on `background` and `surface` even where the camera color alone doesn't.
   */
  badgeRing: string;
  camera: Record<CameraType, string>;
  /** Text and icons on each camera color: whichever of white or ink reads better. */
  onCamera: Record<CameraType, string>;
  /**
   * The camera-density heat map, from sparse to dense. Each step stands out more from the map's
   * land than the one before; below the first the map shows through.
   */
  heatmap: readonly string[];
}

/** Night drive: navy glass. */
const dark: ThemeColors = {
  background: '#0E1520',
  surface: '#111925',
  surfaceRaised: '#1A2433',
  border: '#263246',
  text: '#EAF0F7',
  textSecondary: '#A3B1C4',
  accent: '#3BE3C3',
  accentText: '#3BE3C3',
  accentStrong: '#3BE3C3',
  onAccent: '#06201B',
  alert: palette.alert,
  alertText: '#FF7A7E',
  alertStrong: '#C4252B',
  onAlert: palette.white,
  overlay: 'rgba(0, 0, 0, 0.6)',
  route: '#3BE3C3',
  routeCasing: '#0B3B36',
  routeAlternate: '#5B6B7A',
  banner: '#111925',
  bannerText: '#EAF0F7',
  bannerSubtext: '#A3B1C4',
  pinRing: '#1B2230',
  pinGlyph: '#1B1300',
  badgeRing: '#1B2230',
  camera: cameraColors.dark,
  onCamera: { alpr: CAMERA_INK_DARK, speed: CAMERA_INK_DARK, red_light: CAMERA_INK_DARK },
  // Embers on navy: deep amber up to the plate-reader amber and a pale-gold core.
  heatmap: ['#7A3F0C', '#C7700F', '#FFB020', '#FFE7A1'],
};

/** Daylight: white rounded cards and a dark navy turn banner. */
const light: ThemeColors = {
  background: '#FFFFFF',
  surface: '#F1F2F4',
  surfaceRaised: '#E6E8EC',
  border: '#E2E4E8',
  text: '#1C1C1E',
  textSecondary: '#5B5B61',
  accent: palette.accent,
  accentText: '#1E63D6',
  accentStrong: '#1E63D6',
  onAccent: palette.white,
  alert: palette.alert,
  alertText: '#C4252B',
  alertStrong: '#C4252B',
  onAlert: palette.white,
  overlay: 'rgba(11, 15, 20, 0.4)',
  route: palette.accent,
  routeCasing: '#FFFFFF',
  routeAlternate: '#9AA7B4',
  banner: '#14213D',
  bannerText: '#FFFFFF',
  bannerSubtext: '#C9D3E6',
  pinRing: '#FFFFFF',
  pinGlyph: palette.white,
  badgeRing: '#5B5B61',
  camera: cameraColors.light,
  onCamera: { alpr: CAMERA_INK_LIGHT, speed: palette.white, red_light: palette.white },
  // Warm on the cream land: pale apricot through the plate-reader orange to a deep red.
  heatmap: ['#F8C68C', '#F5973A', '#E0561B', '#A3202B'],
};

export const colors: Record<ColorScheme, ThemeColors> = { dark, light };

/** The ring around a camera type's map pin: `pinRing`, but white for red-light in both looks. */
export function pinRingColor(c: ThemeColors, type: CameraType): string {
  return type === 'red_light' ? palette.white : c.pinRing;
}

/** 8 pt spacing scale. */
export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 48,
} as const;

export const radius = {
  /** Default corner radius for cards, buttons and sheets. */
  md: 18,
  /** Fully rounded (pills, round icon buttons). */
  pill: 999,
} as const;

/** Minimum touch target in points (Apple HIG / WCAG 2.5.5). */
export const minTouchTarget = 44;

/**
 * Inter family names, one per weight. Android ignores `fontWeight` with a custom font, so each
 * weight is its own family; `src/theme/fonts.ts` loads them under these names.
 */
export const fonts = {
  regular: 'Inter_400Regular',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold',
} as const;

/**
 * Type ramp in Inter. Sizes are points and scale with the user's text size setting; never put
 * text in a fixed-height container. Set a weight with `fontFamily` from `fonts`, never
 * `fontWeight`.
 */
export const typography = {
  title: { fontSize: 28, lineHeight: 34, fontFamily: fonts.bold },
  heading: { fontSize: 20, lineHeight: 26, fontFamily: fonts.semibold },
  body: { fontSize: 17, lineHeight: 24, fontFamily: fonts.regular },
  bodyStrong: { fontSize: 17, lineHeight: 24, fontFamily: fonts.semibold },
  /**
   * Button labels. 19 pt bold counts as WCAG "large text", so white on the Daylight
   * blue (4.0:1) and on the alert red (3.9:1) meet AA.
   */
  label: { fontSize: 19, lineHeight: 24, fontFamily: fonts.bold },
  caption: { fontSize: 14, lineHeight: 20, fontFamily: fonts.regular },
  overline: { fontSize: 13, lineHeight: 18, fontFamily: fonts.semibold, letterSpacing: 0.6 },
} as const;

export interface Theme {
  scheme: ColorScheme;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  minTouchTarget: number;
  typography: typeof typography;
}

export function themeFor(scheme: ColorScheme): Theme {
  return { scheme, colors: colors[scheme], spacing, radius, minTouchTarget, typography };
}
