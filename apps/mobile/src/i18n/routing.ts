import type { CameraType, PlaceCategory, RoadAvoid } from '@sightroute/core';
import { routingEs } from './es/routing';
import { localize } from './localize';

/**
 * Strings for search and route preview. Kept out of `en.ts` so parallel work on other screens
 * doesn't conflict. Same rules as `en.ts`: privacy and awareness framing only.
 */
const ROAD_AVOID_NAMES: Record<RoadAvoid, string> = {
  tolls: 'tolls',
  highways: 'highways',
  ferries: 'ferries',
};

const CAMERA_TYPE_ORDER: readonly CameraType[] = ['alpr', 'speed', 'red_light'];
const CAMERA_TYPE_WORDS: Record<CameraType, [string, string]> = {
  alpr: ['plate reader', 'plate readers'],
  speed: ['speed camera', 'speed cameras'],
  red_light: ['red-light camera', 'red-light cameras'],
};

export const routingEn = {
  search: {
    placeholder: 'Search for a place or address',
    /** The search field when adding a stop to a trip (Route preview → Add stop). */
    stopPlaceholder: 'Search for a stop on the way',
    stopResultHint: 'Adds this place as a stop on your trip.',
    stopNotAddedTitle: 'Couldn’t add this stop',
    stopNotAddedBody: 'It’s already on your trip, or the trip has 3 stops.',
    inputLabel: 'Search',
    clear: 'Clear search',
    home: 'Home',
    work: 'Work',
    setHomeHint: 'Long-press a search result to set Home',
    setWorkHint: 'Long-press a search result to set Work',
    recents: 'Recent',
    searching: 'Searching…',
    noResults: 'No places found. Try a different spelling or add a city.',
    unavailableTitle: 'Search is temporarily unavailable',
    unavailableBody: 'Check your connection. The map and camera alerts still work.',
    retry: 'Try again',
    resultHint: 'Plans a route here. Long-press to save as Home or Work.',
    saveTitle: (name: string) => `Save “${name}”`,
    setAsHome: 'Set as Home',
    setAsWork: 'Set as Work',
    removeTitle: (which: string) => `Remove ${which}?`,
    remove: 'Remove',
    privacyNote:
      'Searches go through Sightroute’s relay, which keeps nothing about you, so Geoapify (or LocationIQ, when Geoapify is busy) sees the words but not who you are. Business names are also looked up in Sightroute’s own copy of Overture Maps and, when that finds too little, by TomTom, which likewise sees only the words and an area of about 1 km. Identical searches may be answered from a shared cache for up to an hour.',
    categoriesLabel: 'Find nearby',
    categories: {
      gas: 'Gas',
      food: 'Food',
      coffee: 'Coffee',
      ev_charging: 'EV charging',
      parking: 'Parking',
      groceries: 'Groceries',
    } satisfies Record<PlaceCategory, string>,
    categoryHint: 'Lists places of this kind near you, nearest first',
    categoryLoading: 'Finding places nearby…',
    categoryEmpty: 'Nothing of this kind found nearby.',
    categoryNoLocationTitle: 'Turn on location to find places nearby',
    categoryNoLocationBody:
      'Sightroute sends only your approximate location, to within about a kilometer, to find them.',
    turnOnLocation: 'Turn on location',
    categoryResultLabel: (distance: string, label?: string) =>
      label ? `${distance} · ${label}` : distance,
    /** A business result: its kind, how far it is and its address, whichever are known. */
    businessResultLabel: (category?: string, distance?: string, address?: string) =>
      [category, distance, address].filter(Boolean).join(' · '),
    categoryPrivacyNote:
      'Nearby places are found from your approximate location (to about 1 km) through the same relay as search. Distances are worked out on your phone.',
  },

  route: {
    to: 'To',
    privacyRoute: 'Privacy route',
    privacyRouteHint: 'Plans around plate-reader cameras where a route is close enough',
    privacyRouteHintAll: 'Plans around plate-reader, speed and red-light cameras where it can',
    go: 'Go',
    goHint: 'Starts turn-by-turn guidance on the selected route',
    loading: 'Finding routes…',
    /** The preview opened from a link outside the app: nothing is planned until this is tapped. */
    showRoutes: 'Show routes',
    showRoutesBody:
      'Opened from a link. Show routes plans the trip from where you are, which sends your location and this place to our routing service.',
    unavailableTitle: 'Routing temporarily unavailable',
    unavailableBody:
      'Sightroute couldn’t reach its routing service. The map and camera alerts still work.',
    noRouteTitle: 'No route found',
    noRouteBody: 'There’s no drivable route to this place. Try a nearby address.',
    noLocationTitle: 'Turn on location to plan a route',
    noLocationBody:
      'Sightroute needs your location while you use the app to plan from where you are.',
    turnOnLocation: 'Turn on location',
    retry: 'Try again',
    fastest: 'Fastest',
    recommendedPrivacy: 'Privacy route',
    arrive: (clock: string) => `Arrive ${clock}`,
    camerasUnknown: 'Camera data unavailable',
    cameras: (n: number) => (n === 0 ? 'No cameras' : `${n} ${n === 1 ? 'camera' : 'cameras'}`),
    avoids: (avoided: number, total: number, extraMinutes: number) =>
      `Avoids ${avoided} of ${total} ${total === 1 ? 'camera' : 'cameras'} · ${
        extraMinutes > 0 ? `+${extraMinutes} min` : 'no extra time'
      }`,
    unavoidable: (n: number) =>
      `${n} ${n === 1 ? 'camera' : 'cameras'} can’t be avoided on this trip`,
    degradedTitle: 'Couldn’t finish finding a Privacy route',
    degradedBody: 'Showing the best route found so far.',
    degradedBodyRateLimited: 'Sightroute is busy right now. Showing the best route found so far.',
    degradedBodyNetwork: 'The connection dropped. Showing the best route found so far.',
    /** "Avoiding tolls and ferries": the Route options this plan was made with. */
    avoiding: (features: readonly RoadAvoid[]) => {
      const names = features.map((f) => ROAD_AVOID_NAMES[f]);
      const list =
        names.length <= 1
          ? (names[0] ?? '')
          : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      return `Avoiding ${list}`;
    },
    cardLabel: (parts: string[]) => parts.filter(Boolean).join(', '),
    selectHint: 'Selects this route',
    /** Names the list of route cards for screen readers. */
    listLabel: 'Routes',
    mapLabel: 'Map of the routes',
    stops: 'Stops',
    /** A stop's number on the list and on the map. */
    stopNumber: (n: number) => `Stop ${n}`,
    addStop: 'Add stop',
    addStopHint: 'Search for a place to stop at on the way, like gas or food',
    stopsFull: 'Up to 3 stops',
    removeStop: (name: string) => `Remove stop ${name}`,
    moveStopUp: (name: string) => `Move ${name} earlier`,
    moveStopDown: (name: string) => `Move ${name} later`,
  },

  /** The fastest route and the Privacy route side by side, above the route cards. */
  compare: {
    title: 'Compare',
    fastest: 'Fastest',
    privacy: 'Privacy',
    /** "Fastest · 23 min · 12 cameras", "Privacy · 27 min · 2 cameras (+4 min)". */
    option: (name: string, duration: string, cameras: number, extra: number, privacy: boolean) =>
      `${name} · ${duration} · ${
        cameras === 0 ? 'no cameras' : `${cameras} ${cameras === 1 ? 'camera' : 'cameras'}`
      }${privacy ? (extra > 0 ? ` (+${extra} min)` : ' (no extra time)') : ''}`,
    /** Without camera data: "Fastest · 23 min". */
    optionNoCameras: (name: string, duration: string) => `${name} · ${duration}`,
    /** The count of each type, for VoiceOver: "2 plate readers, 1 speed camera". */
    byType: (counts: Record<CameraType, number>) =>
      CAMERA_TYPE_ORDER.filter((type) => counts[type] > 0)
        .map((type) => {
          const [one, many] = CAMERA_TYPE_WORDS[type];
          return `${counts[type]} ${counts[type] === 1 ? one : many}`;
        })
        .join(', '),
    extra: (minutes: number) => (minutes > 0 ? `+${minutes} min` : 'No extra time'),
    compareButton: 'Compare with Privacy route',
    compareHint: 'Plans a route around plate readers so you can choose between the two',
    comparing: 'Finding a Privacy route…',
    compareFailed: 'Couldn’t find a Privacy route to compare. The fastest route is ready.',
    samePrivacy: 'The fastest route already has the fewest cameras.',
    selectHint: 'Selects this route',
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const routingStrings = localize(routingEn, routingEs);

export type RoutingStrings = typeof routingStrings;
