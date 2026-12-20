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
    noLocation: [
      'Turn on location for Sightroute on your iPhone to plan a route.',
      'Turn on location on iPhone',
    ],
  },

  trip: {
    rerouting: 'Rerouting…',
    rerouteUnavailable: 'Offline. Rerouting unavailable.',
    locating: 'Finding your location…',
    permission: [
      'Turn on location for Sightroute on your iPhone to start guidance.',
      'Turn on location on iPhone',
    ],
    unavailable: ['Sightroute can’t get your location right now.', 'Location unavailable'],
  },

  /** Shown when the app has never been set up on the phone. */
  setup: ['Open Sightroute on your iPhone to finish setting it up.', 'Finish setup on iPhone'],
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const carplayStrings = localize(carplayEn, carplayEs);
