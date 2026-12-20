import type { PlaceCategory, RoadAvoid } from '@sightroute/core';

/**
 * Strings for search and route preview. Kept out of `en.ts` so parallel work on other screens
 * doesn't conflict. Same rules as `en.ts`: privacy and awareness framing only.
 */
const ROAD_AVOID_NAMES: Record<RoadAvoid, string> = {
  tolls: 'tolls',
  highways: 'highways',
  ferries: 'ferries',
};

export const routingStrings = {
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
      'Searches go through Sightroute’s relay, which keeps nothing, so Geoapify sees the words but not who you are.',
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
} as const;

export type RoutingStrings = typeof routingStrings;
