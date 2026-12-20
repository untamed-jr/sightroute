import type {
  CircleLayerSpecification,
  FillLayerSpecification,
  HeatmapLayerSpecification,
  LineLayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from '@maplibre/maplibre-react-native';
import type { CameraType, LatLng } from '@sightroute/core';

import type { ColorScheme, ThemeColors } from '../theme/tokens';
import { HEAT_FADE } from './cameraFeatures';
import { PIN_SHAPES, pinImageName, pinReach } from './pinShapes';

/** A MapLibre style expression (the style spec's ExpressionSpecification). */
export type ExpressionSpecification = Extract<
  NonNullable<NonNullable<CircleLayerSpecification['paint']>['circle-radius']>,
  readonly unknown[]
>;

/**
 * The bundled map styles: Daylight (light) and Night drive (dark). Both are OpenFreeMap Liberty
 * recolored by `npm run map-style` (tools/map-style), and still load tiles, glyphs and sprites
 * from OpenFreeMap only. Edit the build script, not the JSON.
 */
export const MAP_STYLES: Record<ColorScheme, StyleSpecification> = {
  /* eslint-disable @typescript-eslint/no-require-imports */
  light: require('../../assets/map/daylight.json') as StyleSpecification,
  dark: require('../../assets/map/night.json') as StyleSpecification,
  /* eslint-enable @typescript-eslint/no-require-imports */
};

/** Shown when location is off: the continental US. */
export const US_CENTER: LatLng = { lat: 39.5, lon: -98.35 };
export const US_ZOOM = 3.3;
/** Zoom when centered on the user: a few blocks around them. */
export const USER_ZOOM = 14;

/** A font every OpenFreeMap style's glyph server provides. */
const LABEL_FONT = ['Noto Sans Bold'];

/**
 * Pin glyph images by name: white glyphs for Daylight, named by camera type, and dark-ink twins
 * for Night drive (`colors.pinGlyph`), named `<type>-ink`. Both sets are always registered, so a
 * switch of look never asks for a missing image.
 */
export const CAMERA_GLYPH_IMAGES: Record<
  string,
  { source: number; type: CameraType; scheme: ColorScheme }
> = {
  /* eslint-disable @typescript-eslint/no-require-imports */
  alpr: { source: require('../../assets/icons/alpr.png') as number, type: 'alpr', scheme: 'light' },
  speed: {
    source: require('../../assets/icons/speed.png') as number,
    type: 'speed',
    scheme: 'light',
  },
  red_light: {
    source: require('../../assets/icons/red_light.png') as number,
    type: 'red_light',
    scheme: 'light',
  },
  'alpr-ink': {
    source: require('../../assets/icons/alpr-ink.png') as number,
    type: 'alpr',
    scheme: 'dark',
  },
  'speed-ink': {
    source: require('../../assets/icons/speed-ink.png') as number,
    type: 'speed',
    scheme: 'dark',
  },
  'red_light-ink': {
    source: require('../../assets/icons/red_light-ink.png') as number,
    type: 'red_light',
    scheme: 'dark',
  },
  /* eslint-enable @typescript-eslint/no-require-imports */
};

/**
 * Shape-coded pin bodies (Settings → Accessibility), named by `pinImageName`: the type color in
 * its ring, as a rounded square, circle or diamond. Always registered, like the glyphs.
 */
export const CAMERA_PIN_IMAGES: Record<
  string,
  { source: number; type: CameraType; scheme: ColorScheme }
> = {
  /* eslint-disable @typescript-eslint/no-require-imports */
  [pinImageName('alpr', 'light')]: {
    source: require('../../assets/pins/alpr-light.png') as number,
    type: 'alpr',
    scheme: 'light',
  },
  [pinImageName('speed', 'light')]: {
    source: require('../../assets/pins/speed-light.png') as number,
    type: 'speed',
    scheme: 'light',
  },
  [pinImageName('red_light', 'light')]: {
    source: require('../../assets/pins/red_light-light.png') as number,
    type: 'red_light',
    scheme: 'light',
  },
  [pinImageName('alpr', 'dark')]: {
    source: require('../../assets/pins/alpr-dark.png') as number,
    type: 'alpr',
    scheme: 'dark',
  },
  [pinImageName('speed', 'dark')]: {
    source: require('../../assets/pins/speed-dark.png') as number,
    type: 'speed',
    scheme: 'dark',
  },
  [pinImageName('red_light', 'dark')]: {
    source: require('../../assets/pins/red_light-dark.png') as number,
    type: 'red_light',
    scheme: 'dark',
  },
  /* eslint-enable @typescript-eslint/no-require-imports */
};

/** The glyph and pin images for MapLibre's `Images`. */
export const CAMERA_GLYPH_SOURCES: Record<string, number> = Object.fromEntries(
  Object.entries({ ...CAMERA_GLYPH_IMAGES, ...CAMERA_PIN_IMAGES }).map(([name, image]) => [
    name,
    image.source,
  ]),
);

function byType(
  values: Record<CameraType, string>,
  fallback: string,
  key: ExpressionSpecification,
): ExpressionSpecification {
  return [
    'match',
    key,
    'alpr',
    values.alpr,
    'speed',
    values.speed,
    'red_light',
    values.red_light,
    fallback,
  ];
}

function typeColor(colors: ThemeColors, key: ExpressionSpecification): ExpressionSpecification {
  return byType(colors.camera, colors.accent, key);
}

/** Clusters (native) and grid counts (precomputed) both carry a count above 1 in `n`. */
const CLUSTER_FILTER: ExpressionSpecification = [
  'any',
  ['has', 'point_count'],
  ['>', ['get', 'n'], 1],
];
const SINGLE_FILTER: ExpressionSpecification = [
  'all',
  ['!', ['has', 'point_count']],
  ['==', ['get', 'n'], 1],
];

/** The main type of a cluster: the one with the most cameras (ALPR wins ties). */
const CLUSTER_TYPE: ExpressionSpecification = [
  'case',
  ['all', ['>=', ['get', 'a'], ['get', 's']], ['>=', ['get', 'a'], ['get', 'r']]],
  'alpr',
  ['>=', ['get', 's'], ['get', 'r']],
  'speed',
  'red_light',
];

/** "12", "980", "1.2k", "15k". */
const CLUSTER_LABEL: ExpressionSpecification = [
  'case',
  ['>=', ['get', 'n'], 10000],
  ['concat', ['to-string', ['round', ['/', ['get', 'n'], 1000]]], 'k'],
  ['>=', ['get', 'n'], 1000],
  ['concat', ['to-string', ['/', ['round', ['/', ['get', 'n'], 100]], 10]], 'k'],
  ['to-string', ['get', 'n']],
];

function sumProperty(key: string): [ExpressionSpecification, ExpressionSpecification] {
  return [
    ['+', ['accumulated'], ['get', key]],
    ['get', key],
  ];
}

/**
 * Sums the per-type counts when the map clusters camera features. Uses the explicit
 * `[reduce, map]` form, which both native SDKs parse as two expressions.
 */
export const CLUSTER_PROPERTIES = {
  n: sumProperty('n'),
  a: sumProperty('a'),
  s: sumProperty('s'),
  r: sumProperty('r'),
};

export interface CameraLayerStyles {
  clusterCircle: CircleLayerSpecification['paint'];
  clusterLabel: {
    layout: SymbolLayerSpecification['layout'];
    paint: SymbolLayerSpecification['paint'];
  };
  cameraCircle: CircleLayerSpecification['paint'];
  /** Shows the round pins, or hides them when the shape-coded pins are on. */
  cameraCircleLayout: CircleLayerSpecification['layout'];
  /** The shape-coded pins (a symbol layer of pin images), shown only when they are on. */
  cameraShape: SymbolLayerSpecification['layout'];
  /** Night drive's soft glow under each pin, in the type color. Null in Daylight. */
  cameraGlow: CircleLayerSpecification['paint'] | null;
  /** A halo under the camera being alerted. */
  cameraHighlight: CircleLayerSpecification['paint'];
  cameraGlyph: SymbolLayerSpecification['layout'];
  /**
   * Paint of the glyphs and of the shape-coded pins: fading in over the heat map, or fully
   * shown (`icon-opacity` 1).
   */
  cameraGlyphPaint: NonNullable<SymbolLayerSpecification['paint']>;
  wedge: FillLayerSpecification['paint'];
  wedgeOutline: LineLayerSpecification['paint'];
  clusterFilter: ExpressionSpecification;
  singleFilter: ExpressionSpecification;
}

/** Pin radius by zoom: [zoom, radius] stops. */
const PIN_RADIUS_STOPS: [number, number][] = [
  [9, 7],
  [13, 11],
  [17, 14],
];
/** The Night drive glow reaches this far beyond the pin. */
const GLOW_SCALE = 1.6;
/** The round pin's ring, drawn outside its radius. */
const PIN_STROKE = 2.5;

/**
 * Shape-coded pin icon-size by zoom: the speed (circle) image at this size covers exactly what
 * the round pin and its ring do, and the other shapes keep the same scale.
 */
function shapeSizeByZoom(): ExpressionSpecification {
  const reach = pinReach(PIN_SHAPES.speed.outer);
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...PIN_RADIUS_STOPS.flatMap(([zoom, r]) => [zoom, (r + PIN_STROKE) / reach]),
  ] as ExpressionSpecification;
}

export interface CameraLayerOptions {
  /** Settings → Accessibility → Shape-coded camera pins. */
  shapedPins?: boolean;
}

function radiusByZoom(scale: number): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...PIN_RADIUS_STOPS.flatMap(([zoom, r]) => [zoom, r * scale]),
  ] as ExpressionSpecification;
}

/** A zoom range over which something fades in (or out). */
export interface ZoomFade {
  start: number;
  end: number;
}

/** An opacity that goes from 0 at `fade.start` to `to` at `fade.end`; `to` without a fade. */
function fadeIn(
  fade: ZoomFade | undefined,
  to: number,
): ExpressionSpecification | number | undefined {
  if (!fade) return undefined;
  return ['interpolate', ['linear'], ['zoom'], fade.start, 0, fade.end, to];
}

export interface CameraLayerStyleOptions extends CameraLayerOptions {
  /** With the heat map on: pins and clusters fade in over these zooms as the heat fades out. */
  fadeIn?: ZoomFade;
}

/**
 * Paint and layout for the camera layer: round pins (or, with `shapedPins`, a rounded square,
 * circle or diamond per type) in the look's camera colors with a ring of
 * `pinRing` (white for red-light), a white glyph in Daylight and a dark-ink one in Night drive,
 * glowing in Night drive.
 */
export function cameraLayerStyles(
  colors: ThemeColors,
  scheme: ColorScheme,
  options: CameraLayerStyleOptions = {},
): CameraLayerStyles {
  const fade = options.fadeIn;
  const shapedPins = options.shapedPins ?? false;
  // Every faded key is always present, set to its full value without the fade: MapLibre React
  // Native applies only the paint keys it is given, so a key left out when the heat map is turned
  // off would keep the fade until the map is remounted (as `NO_GLOW` does for the glow).
  const shown = (opacity: number) => fadeIn(fade, opacity) ?? opacity;
  const markerStroke = colors.pinRing;
  // The spec's red-light pins wear a white ring in both looks.
  const pinRing: ExpressionSpecification = [
    'match',
    ['get', 'type'],
    'red_light',
    '#FFFFFF',
    markerStroke,
  ];
  return {
    clusterFilter: CLUSTER_FILTER,
    singleFilter: SINGLE_FILTER,
    clusterCircle: {
      'circle-color': typeColor(colors, CLUSTER_TYPE),
      'circle-opacity': shown(0.92),
      'circle-radius': ['step', ['get', 'n'], 15, 10, 18, 100, 22, 1000, 27],
      'circle-stroke-color': markerStroke,
      'circle-stroke-width': 2,
      'circle-stroke-opacity': shown(1),
    },
    clusterLabel: {
      layout: {
        'text-field': CLUSTER_LABEL,
        'text-font': LABEL_FONT,
        'text-size': 13,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': byType(colors.onCamera, colors.onAccent, CLUSTER_TYPE),
        'text-opacity': shown(1),
      },
    },
    cameraCircle: {
      'circle-color': typeColor(colors, ['get', 'type']),
      'circle-radius': radiusByZoom(1),
      'circle-stroke-color': pinRing,
      'circle-stroke-width': PIN_STROKE,
      'circle-opacity': shown(1),
      'circle-stroke-opacity': shown(1),
    },
    cameraCircleLayout: { visibility: shapedPins ? 'none' : 'visible' },
    cameraShape: {
      visibility: shapedPins ? 'visible' : 'none',
      'icon-image': ['concat', 'pin-', ['get', 'type'], `-${scheme}`],
      'icon-size': shapeSizeByZoom(),
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
    cameraGlow:
      scheme === 'dark'
        ? {
            'circle-color': typeColor(colors, ['get', 'type']),
            'circle-radius': radiusByZoom(GLOW_SCALE),
            'circle-blur': 1,
            'circle-opacity': shown(0.45),
          }
        : null,
    cameraHighlight: {
      'circle-color': typeColor(colors, ['get', 'type']),
      'circle-opacity': 0.35,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 14, 13, 20, 17, 26],
      'circle-stroke-color': typeColor(colors, ['get', 'type']),
      'circle-stroke-width': 2,
    },
    cameraGlyph: {
      'icon-image': scheme === 'dark' ? ['concat', ['get', 'type'], '-ink'] : ['get', 'type'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.38, 13, 0.6, 17, 0.78],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
    // Also the shaped pins' paint.
    cameraGlyphPaint: { 'icon-opacity': shown(1) },
    wedge: {
      'fill-color': typeColor(colors, ['get', 'type']),
      'fill-opacity': 0.22,
    },
    wedgeOutline: {
      'line-color': typeColor(colors, ['get', 'type']),
      'line-opacity': 0.5,
      'line-width': 1,
    },
  };
}

/** `ln(1 + n)` at which a heat point weighs fully: about 150 cameras in one cell. */
const HEAT_FULL_WEIGHT_LN = 5;

/** `#RRGGBB` as `rgba(r, g, b, 0)`: the color fully transparent, for the ramp's start. */
function clear(hex: string): string {
  const v = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgba(${v(1)}, ${v(3)}, ${v(5)}, 0)`;
}

/**
 * Paint for the camera-density heat map: points weighted by their camera count `n` (on a log
 * scale, so a city doesn't drown out the rest), colored with the look's ramp from clear to its
 * hottest color, and fading out over `fade` as the pins fade in.
 */
export function heatmapLayerStyles(
  colors: ThemeColors,
  fade: ZoomFade = HEAT_FADE,
): NonNullable<HeatmapLayerSpecification['paint']> {
  const ramp = colors.heatmap;
  const stops = ramp.flatMap((color, i) => [0.1 + (0.9 * i) / Math.max(1, ramp.length - 1), color]);
  return {
    'heatmap-weight': [
      'interpolate',
      ['linear'],
      ['ln', ['+', 1, ['get', 'n']]],
      0,
      0,
      HEAT_FULL_WEIGHT_LN,
      1,
    ],
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.6, fade.end, 1.4],
    'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 12, 8, 20, fade.end, 28],
    'heatmap-color': [
      'interpolate',
      ['linear'],
      ['heatmap-density'],
      0,
      clear(ramp[0] ?? '#000000'),
      ...stops,
    ] as ExpressionSpecification,
    'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], fade.start, 0.8, fade.end, 0],
  };
}

export interface RouteLayerStyles {
  casing: LineLayerSpecification['paint'];
  selected: LineLayerSpecification['paint'];
  alternate: LineLayerSpecification['paint'];
  lineLayout: LineLayerSpecification['layout'];
}

/** Route lines: the selected route in the route color over a casing, alternates muted. */
export function routeLayerStyles(colors: ThemeColors): RouteLayerStyles {
  return {
    lineLayout: { 'line-cap': 'round', 'line-join': 'round' },
    casing: {
      'line-color': colors.routeCasing,
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 7, 16, 14],
    },
    selected: {
      'line-color': colors.route,
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 16, 9],
    },
    alternate: {
      'line-color': colors.routeAlternate,
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 16, 7],
      'line-opacity': 0.9,
    },
  };
}
