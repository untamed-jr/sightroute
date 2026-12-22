import { carplayEs } from './es/carplay';
import { localize } from './localize';

/**
 * Strings for the CarPlay display. CarPlay draws them in its own templates, so they are short,
 * and most come with a shorter variant for narrow screens. Wording shared with the phone (route
 * summaries, camera names, statuses) comes from `routing.ts` and `nav.ts`, not from here.
 */
export const carplayEn = {
  buttons: {
    search: 'Search',
    places: 'Places',
    end: 'End',
    mute: 'Mute',
    unmute: 'Unmute',
    ok: 'OK',
    dismiss: 'Dismiss',
    go: 'Go',
    cancel: 'Cancel',
  },

  places: {
    title: 'Places',
    saved: 'Saved',
    recent: 'Recent',
    emptyTitle: 'No saved places yet',
    emptySubtitle: 'Places you search for show up here.',
  },

  results: {
    title: 'Results',
    emptyTitle: 'No places found',
    emptySubtitle: 'Try a different spelling or add a city.',
    unavailableTitle: 'Search is temporarily unavailable',
    unavailableSubtitle: 'Check your connection and try again.',
  },

  preview: {
    /** A route with no name of its own. */
    route: 'Route',
    via: (summary: string) => `Via ${summary}`,
  },

  planning: {
    unavailable: ['Routing is temporarily unavailable. Try again shortly.', 'Routing unavailable'],
    noRoute: ['No drivable route to this place.', 'No route found'],
    noLocation: ['Location is off for Sightroute, so a route can’t be planned.', 'Location is off'],
  },

  trip: {
    rerouting: 'Rerouting…',
    rerouteUnavailable: 'Offline. Rerouting unavailable.',
    locating: 'Finding your location…',
    permission: ['Location is off for Sightroute, so guidance can’t start.', 'Location is off'],
    unavailable: ['Sightroute can’t get your location right now.', 'Location unavailable'],
  },

  /**
   * Shown once when the car connects without location. They state the condition and what still
   * works; Apple's CarPlay guide forbids asking the driver to use the iPhone.
   */
  location: {
    /** Not answered yet. */
    needed: [
      'Sightroute needs location access for routes and camera alerts. The map and search still work.',
      'Location access is needed for routes and alerts.',
      'Location access needed',
    ],
    off: [
      'Location is off for Sightroute. The map and search still work, but not routes or camera alerts.',
      'Location is off: no routes or alerts.',
      'Location is off',
    ],
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const carplayStrings = localize(carplayEn, carplayEs);
