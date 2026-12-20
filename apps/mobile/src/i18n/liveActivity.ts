import type { CameraType } from '@sightroute/core';
import { liveActivityEs } from './es/liveActivity';
import { localize } from './localize';

/**
 * Strings for the trip's Live Activity (Lock Screen and Dynamic Island). There is little room,
 * so camera names are shorter than the phone's. Wording shared with the trip screen comes from
 * `nav.ts`.
 */
export const liveActivityEn = {
  /** Short camera names: "Plate reader in 0.3 mi" has to fit on one line. */
  cameraNames: {
    alpr: 'Plate reader',
    speed: 'Speed camera',
    red_light: 'Red light camera',
  } satisfies Record<CameraType, string>,
  cameraIn: (cameraName: string, distance: string) => `${cameraName} in ${distance}`,
  /** Shown when the app has stopped updating the activity (it was closed, or lost its place). */
  stale: 'Open Sightroute to continue',
  /** The Settings switch. */
  setting: 'Show trip on Lock Screen',
  settingHint: 'Next turn, arrival time and camera warnings on the Lock Screen while you drive',
};

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const liveActivityStrings = localize(liveActivityEn, liveActivityEs);
