import type { CameraType } from '@sightroute/core';

import { navStrings } from './nav';
import { notificationEs } from './es/notifications';
import { localize } from './localize';

/**
 * Strings for camera alerts as notifications on the Lock Screen and Apple Watch. Kept apart from
 * `en.ts` so parallel work doesn't conflict. Same rules: privacy and awareness framing only.
 */
export const notificationEn = {
  setting: 'Alert on Apple Watch and Lock Screen',
  settingHint:
    'With the phone locked or Sightroute in the background, each camera alert also shows as a notification, which your Apple Watch taps on your wrist. Made on this phone; nothing is sent anywhere.',
  deniedTitle: 'Notifications are off for Sightroute',
  deniedBody:
    'To get camera alerts on your Apple Watch and Lock Screen, allow notifications for Sightroute in Settings.',
  openSettings: 'Open Settings',
  /** "License plate camera ahead": the same words as the voice. */
  title: (type: CameraType) => `${navStrings.cameraNames[type]} ahead`,
  /** "In 0.3 mi". */
  body: (distance: string) => `In ${distance}`,
};

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const notificationStrings = localize(notificationEn, notificationEs);
