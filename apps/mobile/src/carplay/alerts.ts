import { formatDistance, type Units } from '@sightroute/core';

import type { CarPlayNavigationAlert } from '../../modules/carplay';
import type { ActiveAlert } from '../alerts/useCameraAlerts';
import { carplayStrings } from '../i18n/carplay';
import { navStrings } from '../i18n/nav';

/** How long a camera warning stays on the car's display unless the camera is passed first. */
export const CAMERA_ALERT_SECONDS = 10;

/**
 * The CarPlay banner for a camera coming up: the same words the phone speaks and shows
 * ("License plate camera ahead, 500 ft"), with the camera's name alone for narrow displays.
 * The banner's id is the camera's, so one camera is shown once.
 */
export function cameraAlertFor(alert: ActiveAlert, units: Units): CarPlayNavigationAlert {
  const name = navStrings.cameraNames[alert.camera.type];
  return {
    id: alert.camera.id,
    titleVariants: [
      navStrings.cameraAhead(name, formatDistance(alert.distanceMeters, units)),
      name,
    ],
    subtitleVariants: [],
    systemImage: 'video.fill',
    actionTitle: carplayStrings.buttons.dismiss,
    durationSeconds: CAMERA_ALERT_SECONDS,
  };
}
