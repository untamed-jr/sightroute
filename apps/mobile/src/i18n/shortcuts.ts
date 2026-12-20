import { shortcutsEs } from './es/shortcuts';
import { localize } from './localize';

/**
 * Strings for Siri, the Shortcuts app and the links the widgets open.
 *
 * `native` is wording that iOS reads from Swift at build time (App Intents need literal strings),
 * so it cannot come from here at run time. It is kept here as well so that translators have one
 * list: a test fails if `modules/shortcuts/app-target/SightrouteAppShortcuts.swift` and this
 * file disagree. To translate it, add an `AppShortcuts.strings` file per language to the app
 * target (docs/shortcuts-and-widgets.md).
 */
export const shortcutsEn = {
  /** Shown when "Privacy route home" is asked for and no Home is saved. */
  homeNotSet: {
    title: 'Home isn’t set yet',
    body: 'Search for your home address, then long-press it in the results and choose “Set as Home”.',
  },
  workNotSet: {
    title: 'Work isn’t set yet',
    body: 'Search for your work address, then long-press it in the results and choose “Set as Work”.',
  },
  /** Shown when a route is asked for while a trip or Drive is running. */
  tripRunning: {
    title: 'A trip is already running',
    body: 'End it first, then ask for the route again.',
  },
  ok: 'OK',
  /** A Drive link opened from outside the app (a web page, another app, a widget). */
  confirmDrive: {
    title: 'Start Drive?',
    body: 'Drive alerts you to cameras ahead and uses your location until you end it.',
    start: 'Start Drive',
    cancel: 'Not now',
  },

  native: {
    /** `$APP` stands for the app's name, which every Siri phrase must contain. */
    privacyHome: {
      title: 'Privacy route home',
      phrases: ['Privacy route home with $APP', 'Take a privacy route home with $APP'],
    },
    privacyWork: {
      title: 'Privacy route to work',
      phrases: ['Privacy route to work with $APP', 'Take a privacy route to work with $APP'],
    },
    drive: {
      title: 'Drive',
      phrases: ['Drive with $APP', 'Start driving with $APP'],
    },
    camerasNearby: {
      title: 'Show cameras near me',
      phrases: ['Show cameras near me with $APP', 'Show cameras nearby with $APP'],
    },
  },
};

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const shortcutsStrings = localize(shortcutsEn, shortcutsEs);
