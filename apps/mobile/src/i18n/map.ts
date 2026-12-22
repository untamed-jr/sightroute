import type { CameraType, Units } from '@sightroute/core';
import { mapEs } from './es/map';
import { localize } from './localize';

/**
 * Strings for the map home, the camera layer and the camera detail sheet. Copy is about
 * privacy and awareness, never about getting around enforcement.
 */
export const mapEn = {
  searchPlaceholder: 'Search places or addresses',
  searchLabel: 'Search',
  searchHint: 'Opens search for a place or address',

  recenter: 'Show my location',
  recenterHint: 'Centers the map on you and follows you',
  layers: 'Map layers',
  layersHint: 'Choose which cameras show, the density map and the map theme',
  settings: 'Settings',

  nearby: (count: number, units: Units) =>
    `${count.toLocaleString('en-US')} ${count === 1 ? 'camera' : 'cameras'} within ${
      units === 'metric' ? '1.6 km' : '1 mile'
    }`,
  nearbyShort: (count: number) => count.toLocaleString('en-US'),

  locationOff: {
    title: 'Location is off',
    body: 'Turn it on to see cameras near you.',
    action: 'Turn on',
    actionHint: 'Asks for location access while using the app',
  },

  /** Under Settings → "Alert me about". */
  settingsAlertTypesNote: 'These choose what alerts you. Map layers choose what the map shows.',

  attribution: '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap',
  attributionHint: 'Opens the OpenStreetMap copyright and license page',
  /** Required by Geoapify's free plan wherever its routes or search results are shown. */
  poweredBy: 'Powered by Geoapify',
  poweredByHint: 'Opens Geoapify’s website. Geoapify plans the routes and finds places.',
  /** Shown under search results that include businesses from Sightroute's Overture index. */
  placesOverture: 'Places: Overture Maps',
  placesOvertureHint:
    'Opens the Overture Maps Foundation website. Business listings come from its open data.',
  /** The link LocationIQ's free plan asks for, under search results. */
  searchByLocationiq: 'Search by LocationIQ.com',
  searchByLocationiqHint: 'Opens LocationIQ’s website. LocationIQ searches when Geoapify is busy.',
  /** Under search results, which phones show without a map. */
  osmData: '© OpenStreetMap contributors',
  /** The credit openrouteservice asks for, on the route preview. */
  openrouteservice: '© openrouteservice by HeiGIT | Data from OpenStreetMap',
  openrouteserviceHint:
    'Opens openrouteservice’s website. It plans the routes when Geoapify is busy.',

  layersSheet: {
    title: 'Map layers',
    cameras: 'Cameras',
    camerasNote: 'Only changes what the map shows. Alerts are set in Settings.',
    heatmap: 'Camera density',
    heatmapHint: 'Shades where cameras cluster when zoomed out, then fades into the pins',
    theme: 'Map theme',
    done: 'Done',
  },

  /** One camera, as named on its detail sheet. */
  cameraType: {
    alpr: 'License plate reader',
    speed: 'Speed camera',
    red_light: 'Red-light camera',
  } satisfies Record<CameraType, string>,

  detail: {
    facing: 'Facing',
    facingUnknown: 'Direction not recorded',
    operator: 'Operator',
    source: 'Source',
    sourceValue: 'OpenStreetMap',
    report: 'Report a missing or wrong camera',
    reportHint: 'Opens the OpenStreetMap editor in your browser',
    close: 'Close',
  },

  /** Eight-point compass words for a facing direction. */
  compass: [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest',
  ] as const,
  facingList: (words: string[]) =>
    words.length <= 1
      ? (words[0] ?? '')
      : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`,

  panel: {
    title: 'Cameras near you',
    empty: 'No cameras within 5 miles.',
    emptyMetric: 'No cameras within 8 km.',
    noLocation: 'Turn on location to see the cameras around you.',
    loading: 'Loading camera data…',
    item: (type: string, distance: string, facing?: string) =>
      facing ? `${type}, ${distance} away, facing ${facing}` : `${type}, ${distance} away`,
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const mapStrings = localize(mapEn, mapEs);
