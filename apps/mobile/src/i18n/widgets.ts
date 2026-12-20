import type { Units } from '@sightroute/core';
import { widgetEs } from './es/widgets';
import { localize } from './localize';

/**
 * Strings for the Home Screen and Lock Screen widgets.
 *
 * The widget has no wording of its own for anything the app can tell it: the strings below go
 * to it with each snapshot (`src/widgets/snapshot.ts`), already in the driver's language and
 * units.
 *
 * `native` is the rest: what the widget shows before the app has ever written a snapshot, and
 * its name and description in the widget gallery, which iOS reads from the extension itself.
 * Those live in `WidgetStrings` in `modules/widgets/targets/Widgets/NearbyWidget.swift`; they are
 * repeated here so translators have one list, and a test fails if the two disagree.
 */
export const widgetEn = {
  /** Under the count. The count itself is drawn large, above. */
  countCaption: (count: number, units: Units) =>
    `${count === 1 ? 'camera' : 'cameras'} within ${units === 'metric' ? '1.6 km' : '1 mile'}`,
  /** In place of the count when the app has no position to count from. */
  noCount: 'Open Sightroute to count cameras near you',
  routeHome: 'Privacy route home',
  drive: 'Drive',

  native: {
    galleryName: 'Cameras near you',
    galleryDescription:
      'Cameras within a mile when Sightroute was last open. One tap to Drive or Privacy route home.',
    countCaption: 'cameras within 1 mile',
    noCount: 'Open Sightroute to count cameras near you',
    routeHome: 'Privacy route home',
    drive: 'Drive',
  },
};

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const widgetStrings = localize(widgetEn, widgetEs);
